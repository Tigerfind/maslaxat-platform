const { Subscription, sequelize } = require('../models');
const { getRedis } = require('../config/redis');
const logger = require('../config/logger');

// Счётчик с интерфейсом Redis поверх таблицы ai_usage: атомарный upsert, как INCR.
const bump = async (key, by) => {
  const [[row]] = await sequelize.query(
    `INSERT INTO ai_usage (key, count, created_at) VALUES (:key, GREATEST(:by, 0), now())
     ON CONFLICT (key) DO UPDATE SET count = GREATEST(ai_usage.count + :by, 0) RETURNING count`,
    { replacements: { key, by } },
  );
  return row.count;
};
const pgCounter = {
  incr: (key) => bump(key, 1),
  decr: (key) => bump(key, -1),
  expire: () => sequelize.query("DELETE FROM ai_usage WHERE created_at < now() - interval '2 days'"),
};

// ─── Лимит ИИ по плану подписки ─────────────────────────────
// AI_FREE_LIMIT — бесплатных вопросов в день; переменной нет — три
const PLAN_LIMITS = { free: Number(process.env.AI_FREE_LIMIT) || 3, basic: Infinity, pro: Infinity };

// Запас вопросов из промокода «+N вопросов»: тратится, когда дневные кончились, и не сгорает.
// Атомарно, как INCR: параллельные запросы не уведут один вопрос дважды. null — запаса нет.
const takeBonus = async (userId) => {
  const [rows] = await sequelize.query(
    'UPDATE subscriptions SET ai_bonus = ai_bonus - 1 WHERE user_id = :userId AND ai_bonus > 0 RETURNING ai_bonus',
    { replacements: { userId } },
  );
  return rows.length ? rows[0].ai_bonus : null;
};
const giveBonus = (userId) => sequelize.query('UPDATE subscriptions SET ai_bonus = ai_bonus + 1 WHERE user_id = :userId', { replacements: { userId } });

// Сутки считаем по Ташкенту (UTC+5 круглый год): иначе «завтра» наступало бы в пять утра
const aiDay = (now = new Date()) => new Date(now.getTime() + 5 * 3600000).toISOString().slice(0, 10);

const checkAIRateLimit = async (req, res, next) => {
  try {
    // Определяем план пользователя
    const subscription = await Subscription.findOne({ where: { userId: req.userId } });
    const plan = subscription?.plan || 'free';
    const now = new Date();

    // BASIC/PRO — безлимит, если подписка активна
    if (plan !== 'free') {
      const isActive = !subscription.expiresAt || subscription.expiresAt > now;
      if (isActive) {
        req.subscriptionPlan = plan;
        return next();
      }
      // Подписка истекла → откатываемся на free
    }

    // FREE: 3 запроса в день через Redis.
    // Без Redis считаем в Postgres: лимит действует всегда, а ИИ не зависит от кэша.
    const redis = getRedis() || pgCounter;

    const today = aiDay();
    const key = `ai_limit:${req.userId}:${today}`;
    const limit = PLAN_LIMITS.free;

    // РЕЗЕРВИРОВАНИЕ (закрывает гонку): атомарно захватываем слот через INCR, а не
    // read-then-increment. incr возвращает новое значение атомарно — конкурентные
    // запросы получают разные n, лимит не пробить пачкой параллельных вызовов.
    const n = await redis.incr(key);
    // TTL ставим на ПЕРВОМ инкременте дня (ключ и так датирован — суточный сброс встроен
    // в ключ, expire лишь GC). Идемпотентно перезаписывать не нужно.
    if (n === 1) await redis.expire(key, 86400);

    if (n > limit) {
      // Превышение: сразу возвращаем слот (этот запрос его не займёт).
      // Refund-on-finish на этой ветке НЕ вешаем — иначе двойной decr.
      await redis.decr(key);
      const left = await takeBonus(req.userId);
      if (left !== null) {
        // Вопрос из запаса; при неуспехе он возвращается в запас, а не в дневной счётчик
        let back = false;
        req.refundAI = () => { if (back) return; back = true; giveBonus(req.userId).catch(() => {}); };
        res.on('finish', () => { if (res.statusCode >= 400) req.refundAI(); });
        res.set('X-AI-Bonus', left);
        req.subscriptionPlan = 'free';
        return next();
      }
      const over = {
        error: 'Достигнут дневной лимит AI запросов (3/день для бесплатного плана)',
        limit,
        used: limit,
        resetAt: `${today}T23:59:59+05:00`,
        upgradeTo: 'basic',
      };
      if (req.letQuick) { req.aiOver = over; return next(); } // решает обработчик: «спасибо» ответит, на вопрос отдаст этот же 429
      return res.status(429).json(over);
    }

    // Слот захвачен. ВОЗВРАТ на неуспехе (сохраняет UX «неуспех не сжигает лимит»):
    // на любой не-2xx ответ — включая ошибку multer, который стоит в цепочке ПОСЛЕ
    // этого гейта и не попадает в try/finally хендлера — возвращаем слот. res.on('finish')
    // ловит любой финальный статус. Идемпотентный флаг — decr максимум один раз.
    // Успешный ответ (в т.ч. fallback Claude, 200) слот ПОТРАЧИВАЕТ — как и раньше.
    let refunded = false;
    req.refundAI = () => {
      if (refunded) return;
      refunded = true;
      redis.decr(key).catch(() => {});
    };
    res.on('finish', () => { if (res.statusCode >= 400) req.refundAI(); });

    res.set('X-AI-Limit', limit);
    res.set('X-AI-Remaining', Math.max(0, limit - n));
    req.subscriptionPlan = 'free';
    req.aiLimitKey = key;
    next();
  } catch (err) {
    logger.error('AI rate limit check failed:', err.message);
    // FAIL-CLOSED: при сбое лимитера не открываем платный Claude без учёта
    return res.status(503).json({ error: 'Лимит временно недоступен, попробуйте позже' });
  }
};

/** То же для чата: лимит кончился — запрос проходит с пометкой req.aiOver, и elex вправе ответить только без модели («спасибо», «кто ты»). */
const checkChatLimit = (req, res, next) => { req.letQuick = true; return checkAIRateLimit(req, res, next); };

/** Занять один вопрос ИИ вне запроса (кнопка в боте). { ok, refund }; ok: false — сегодня бесплатные кончились. */
const reserveAi = async (userId) => {
  const subscription = await Subscription.findOne({ where: { userId } });
  if (subscription && subscription.plan !== 'free' && (!subscription.expiresAt || subscription.expiresAt > new Date())) return { ok: true, refund: () => {} };
  const redis = getRedis() || pgCounter;
  const key = `ai_limit:${userId}:${aiDay()}`;
  const n = await redis.incr(key);
  if (n === 1) await redis.expire(key, 86400);
  if (n > PLAN_LIMITS.free) {
    await redis.decr(key);
    if (await takeBonus(userId) === null) return { ok: false };
    return { ok: true, refund: () => giveBonus(userId).catch(() => {}) };
  }
  return { ok: true, refund: () => redis.decr(key).catch(() => {}) };
};

// Сколько бесплатных вопросов ушло сегодня: тот же счётчик, по которому работает лимит
const aiUsedToday = async (userId) => {
  const key = `ai_limit:${userId}:${aiDay()}`;
  const redis = getRedis();
  if (redis) return parseInt(await redis.get(key), 10) || 0;
  const [rows] = await sequelize.query('SELECT count FROM ai_usage WHERE key = :key', { replacements: { key } });
  return rows[0]?.count || 0;
};

module.exports = { checkAIRateLimit, checkChatLimit, reserveAi, aiDay, aiUsedToday, pgCounter, FREE_LIMIT: PLAN_LIMITS.free };
