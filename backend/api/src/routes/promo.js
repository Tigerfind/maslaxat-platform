const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { validatePromo } = require('../services/promoService');
const { distributedRateLimit } = require('../middleware/distributedRateLimit');

// Проверка кода — путь перебора: счёт и по человеку, и по адресу
const prod = process.env.NODE_ENV === 'production';
const userLimiter = distributedRateLimit({ prefix: 'promo-check', windowSeconds: 60 * 60, max: prod ? 20 : 1000, keyGenerator: (req) => req.userId });
const ipLimiter = distributedRateLimit({ prefix: 'promo-check-ip', windowSeconds: 60 * 60, max: prod ? 40 : 1000, keyGenerator: (req) => req.ip });

// Человеко-читаемые причины отказа
const REASONS = {
  empty: 'Введите промокод',
  notfound: 'Промокод не найден или неактивен',
  expired: 'Срок действия промокода истёк',
  limit: 'Лимит использований промокода исчерпан',
  min: 'Сумма заказа меньше минимальной для этого промокода',
  used: 'Вы уже воспользовались этим промокодом',
  audience: 'Этот промокод не для вашего вида аккаунта',
  notDiscount: 'Этот код не на скидку: примените его в профиле или по ссылке',
};

// ─── POST /api/promo/validate ─────────────────────────────────
// Проверить промокод для суммы. Тело: { code, amount }
router.post('/validate', authenticate, ipLimiter, userLimiter, async (req, res, next) => {
  try {
    const { code, amount } = req.body;
    const result = await validatePromo(code, amount, { userId: req.userId, role: req.userRole });

    if (!result.valid) {
      return res.status(200).json({
        valid: false,
        reason: result.reason, // код для перевода на фронте
        message: REASONS[result.reason] || 'Промокод недействителен',
        minAmount: result.minAmount,
      });
    }

    res.json({
      valid: true,
      code: result.code,
      discountPercent: result.discountPercent,
      discountAmount: result.discountAmount,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
