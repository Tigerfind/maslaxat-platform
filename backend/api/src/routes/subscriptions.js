const router = require('express').Router();
const { Subscription, Payment } = require('../models');
const { authenticate } = require('../middleware/auth');
const { aiUsedToday, FREE_LIMIT } = require('../middleware/aiLimit');
const { computeSubscriptionBenefit } = require('../services/subscriptionService');
const { redeemPromo } = require('../services/promoService');
const { distributedRateLimit } = require('../middleware/distributedRateLimit');

// Код на план стоит денег: перебор ограничен 10 попытками в час на человека
const redeemLimiter = distributedRateLimit({ prefix: 'promo-redeem', windowSeconds: 60 * 60, max: 10, keyGenerator: (req) => req.userId });
// Новые аккаунты обходят счёт по человеку — второй счёт по адресу
const redeemIpLimiter = distributedRateLimit({ prefix: 'promo-redeem-ip', windowSeconds: 60 * 60, max: process.env.NODE_ENV === 'production' ? 30 : 1000, keyGenerator: (req) => req.ip });
const { paymentProvider, testPaymentsAllowed } = require('../services/paymeCheckout');

const PLANS = {
  free:  { price: 0,      aiLimit: FREE_LIMIT,        consultations: 0, label: 'Бесплатный' },
  basic: { price: 99000,  aiLimit: Infinity,  consultations: 1, label: 'Базовый'    },
  pro:   { price: 299000, aiLimit: Infinity,  consultations: 3, label: 'Про'        },
};

// ─── GET /api/subscriptions/plans ────────────────────────────
// Список доступных планов
router.get('/plans', (req, res) => {
  res.json(PLANS);
});

// ─── GET /api/subscriptions/my ───────────────────────────────
// Текущий план пользователя + остаток AI запросов
router.get('/my', authenticate, async (req, res, next) => {
  try {
    let subscription = await Subscription.findOne({ where: { userId: req.userId } });

    if (!subscription) {
      // Создаём free план автоматически
      subscription = await Subscription.create({ userId: req.userId, plan: 'free' });
    }

    const plan = subscription.plan;
    const isExpired = subscription.expiresAt && subscription.expiresAt < new Date();
    const activePlan = isExpired ? 'free' : plan;

    // Остаток AI запросов для free
    const used = activePlan === 'free' ? await aiUsedToday(req.userId) : 0;

    // Остаток бесплатных консультаций по подписке в этом месяце
    const benefit = await computeSubscriptionBenefit(req.userId);

    res.json({
      plan: activePlan,
      expiresAt: subscription.expiresAt,
      isExpired,
      aiLimit: PLANS[activePlan].aiLimit === Infinity ? null : PLANS[activePlan].aiLimit,
      aiUsedToday: Math.min(used, FREE_LIMIT),
      aiBonus: subscription.aiBonus || 0, // вопросы из промокода сверх дневных
      consultationsPerMonth: benefit.limit,
      consultationsLeft: benefit.remaining,
      consultationsUsed: benefit.used,
      price: PLANS[activePlan].price,
    });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/subscriptions/upgrade ─────────────────────────
// Оформление платной подписки. БЕЗОПАСНОСТЬ/ДЕНЬГИ: раньше активировалась БЕСПЛАТНО.
// Теперь проходит через оплату: в dev/test — тестовый платёж (как у консультаций),
// в проде с реальным Payme — активация только после webhook (Фаза 6).
router.post('/upgrade', authenticate, async (req, res, next) => {
  try {
    const { plan } = req.body;

    if (!['basic', 'pro'].includes(plan)) {
      return res.status(400).json({ error: 'Допустимые планы: basic, pro' });
    }

    // В проде подписка активируется только после реальной оплаты Payme (Фаза 6).
    if (!testPaymentsAllowed()) {
      return res.status(501).json({ error: 'Оплата подписки через Payme ещё не подключена' });
    }

    const price = PLANS[plan].price;

    // ТЕСТ-ОПЛАТА подписки: фиксируем платёж в леджере, затем активируем.
    await Payment.create({
      userId: req.userId,
      consultationId: null,
      amount: price,
      currency: 'UZS',
      provider: paymentProvider(),
      status: 'paid',
      providerResponse: { test: true, subscription: plan, paidAt: Date.now() },
    });

    let subscription = await Subscription.findOne({ where: { userId: req.userId } });

    // Продлеваем от текущего срока, если подписка ещё активна (тот же план) —
    // иначе повторная оплата до истечения теряла оплаченный остаток.
    const now = new Date();
    const base = subscription && subscription.plan === plan && subscription.expiresAt && new Date(subscription.expiresAt) > now
      ? new Date(subscription.expiresAt)
      : now;
    const expiresAt = new Date(base);
    expiresAt.setMonth(expiresAt.getMonth() + 1); // +1 месяц

    if (subscription) {
      await subscription.update({ plan, price, expiresAt, source: 'paid' });
    } else {
      subscription = await Subscription.create({ userId: req.userId, plan, price, expiresAt, source: 'paid' });
    }

    res.json({
      success: true,
      plan,
      expiresAt,
      message: `Подписка "${PLANS[plan].label}" оплачена (тест) и активирована до ${expiresAt.toLocaleDateString('ru-RU')}`,
    });
  } catch (err) {
    next(err);
  }
});

// ─── POST /api/subscriptions/redeem ──────────────────────────
// Промокод на план: { code }. Без оплаты, один раз на человека.
const REDEEM_ERRORS = {
  empty: 'Введите промокод',
  notfound: 'Промокод не найден или неактивен',
  expired: 'Срок действия промокода истёк',
  limit: 'Промокод уже использован максимальное число раз',
  used: 'Вы уже воспользовались этим промокодом',
  better: 'У вас уже действует такой же или более полный план',
  audience: 'Этот промокод не для вашего вида аккаунта',
  atBooking: 'Это скидка на запись к юристу: введите код при записи',
};
router.post('/redeem', authenticate, redeemIpLimiter, redeemLimiter, async (req, res, next) => {
  try {
    const r = await redeemPromo(req.body?.code, req.userId, req.userRole);
    if (!r.valid) return res.status(r.reason === 'used' ? 409 : 400).json({ reason: r.reason, error: REDEEM_ERRORS[r.reason] });
    const { valid, ...rest } = r;
    res.json({ success: true, ...rest });
  } catch (err) {
    if (err.name === 'SequelizeUniqueConstraintError') return res.status(409).json({ reason: 'used', error: REDEEM_ERRORS.used });
    next(err);
  }
});

module.exports = router;
