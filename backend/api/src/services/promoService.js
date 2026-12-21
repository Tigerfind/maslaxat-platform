const crypto = require('crypto');
const { Op } = require('sequelize');
const { Promo, PromoRedemption, Subscription, Consultation, User, sequelize } = require('../models');
const { setPlan, PLAN_RANK } = require('./subscriptionService');

const KINDS = ['discount', 'plan', 'ai'];
const AUDIENCES = ['all', 'client', 'lawyer'];
// Человек считается пришедшим по коду, если применил его в первые сутки после регистрации
const NEW_WINDOW_MS = 24 * 3600 * 1000;

const norm = (raw) => String(raw || '').trim().toUpperCase();

// Без похожих знаков (0/O, 1/I/L): код диктуют голосом и переписывают с экрана.
// 32 знака × 8 = 2^40 вариантов: при 10 попытках в час на человека и 30 на адрес перебор бесполезен.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function generateCode() {
  const bytes = crypto.randomBytes(8);
  const chars = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4)}`;
}

const fitsAudience = (promo, role) => promo.audience === 'all' || !role || promo.audience === role;

// Общие проверки: есть, включён, не истёк, не исчерпан, подходит по роли
function baseCheck(promo, role) {
  if (!promo || !promo.isActive) return 'notfound';
  if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) return 'expired';
  if (promo.usageLimit != null && promo.usedCount >= promo.usageLimit) return 'limit';
  if (!fitsAudience(promo, role)) return 'audience';
  return null;
}

// Скидка «один раз на человека»: занятая бронь (оплачена или ждёт оплаты) уже держит код.
// Отменённая или просроченная бронь код отпускает (promoReservedAt = null), и им можно воспользоваться снова.
const discountUsedBy = (promo, userId, transaction) => (!promo.onePerUser || !userId ? null
  : Consultation.findOne({ where: { clientId: userId, promoCode: promo.code, promoReservedAt: { [Op.ne]: null } }, transaction }));

async function discountCheck(promo, amount, { userId, role, transaction } = {}) {
  const reason = baseCheck(promo, role);
  if (reason) return { valid: false, reason };
  const amt = Number(amount) || 0;
  if (amt < (promo.minAmount || 0)) return { valid: false, reason: 'min', minAmount: promo.minAmount };
  if (await discountUsedBy(promo, userId, transaction)) return { valid: false, reason: 'used' };
  return { valid: true, code: promo.code, discountPercent: promo.discountPercent, discountAmount: Math.round((amt * promo.discountPercent) / 100), promo };
}

/**
 * Проверяет код скидки на сумму записи. Единый результат для эндпоинта проверки и для брони
 * (серверу нельзя доверять клиентской скидке).
 */
async function validatePromo(rawCode, amount, { userId, role } = {}) {
  const code = norm(rawCode);
  if (!code) return { valid: false, reason: 'empty' };
  const promo = await Promo.findOne({ where: { code } });
  // Код на план или вопросы при записи не работает — подсказываем, где его ввести
  if (promo && promo.kind !== 'discount' && promo.isActive) return { valid: false, reason: 'notDiscount' };
  return discountCheck(promo && promo.kind === 'discount' ? promo : null, amount, { userId, role });
}

async function reservePromo(rawCode, amount, transaction, { userId, role } = {}) {
  const code = norm(rawCode);
  if (!code) return { valid: false, reason: 'empty' };
  const promo = await Promo.findOne({ where: { code, kind: 'discount' }, transaction, lock: transaction.LOCK.UPDATE });
  const r = await discountCheck(promo, amount, { userId, role, transaction });
  if (r.valid) await promo.increment('usedCount', { by: 1, transaction });
  return r;
}

/**
 * Код на план или на вопросы elex: без оплаты, один раз на человека.
 * План не понижается: у кого уже действует план выше (или тот же бессрочно), код отклоняется;
 * тот же план продлевается с конца срока.
 * @returns {{valid:false, reason} | {valid:true, kind, plan?, expiresAt?, aiCredits?, aiBonus?}}
 */
async function redeemPromo(rawCode, userId, role) {
  const code = norm(rawCode);
  if (!code) return { valid: false, reason: 'empty' };
  return sequelize.transaction(async (transaction) => {
    const promo = await Promo.findOne({ where: { code }, transaction, lock: transaction.LOCK.UPDATE });
    if (promo && promo.kind === 'discount' && promo.isActive) return { valid: false, reason: 'atBooking' };
    const reason = baseCheck(promo && promo.kind !== 'discount' ? promo : null, role);
    if (reason) return { valid: false, reason };
    if (await PromoRedemption.findOne({ where: { promoId: promo.id, userId }, transaction })) return { valid: false, reason: 'used' };
    let out;
    if (promo.kind === 'ai') {
      const [sub] = await Subscription.findOrCreate({ where: { userId }, defaults: { userId, plan: 'free' }, transaction, lock: transaction.LOCK.UPDATE });
      await sub.increment('aiBonus', { by: promo.aiCredits, transaction });
      await sub.reload({ transaction });
      out = { valid: true, kind: 'ai', aiCredits: promo.aiCredits, aiBonus: sub.aiBonus };
    } else {
      const result = await setPlan(userId, promo.plan, { days: promo.planDays, source: `promo:${promo.code}`, extendOnly: true, transaction });
      if (!result) return { valid: false, reason: 'better' };
      out = { valid: true, kind: 'plan', plan: result.plan, expiresAt: result.expiresAt };
    }
    await PromoRedemption.create({ promoId: promo.id, userId }, { transaction });
    await promo.increment('usedCount', { by: 1, transaction });
    return out;
  });
}

const isNew = (user, at, promo) => user && new Date(user.createdAt) >= new Date(promo.createdAt)
  && new Date(at) - new Date(user.createdAt) <= NEW_WINDOW_MS;

/** Кто воспользовался кодом и когда; new — пришёл на платформу по этому коду. */
async function usersOf(promo) {
  const attrs = ['id', 'name', 'email', 'phone', 'role', 'createdAt'];
  if (promo.kind === 'discount') {
    const rows = await Consultation.findAll({
      where: { promoCode: promo.code, promoReservedAt: { [Op.ne]: null } },
      attributes: ['id', 'clientId', 'promoReservedAt', 'createdAt'],
      order: [['createdAt', 'DESC']],
    });
    const users = await User.findAll({ where: { id: [...new Set(rows.map((r) => r.clientId))] }, attributes: attrs });
    const byId = new Map(users.map((u) => [u.id, u]));
    return rows.map((r) => {
      const user = byId.get(r.clientId);
      return { id: r.id, at: r.promoReservedAt || r.createdAt, user, new: isNew(user, r.promoReservedAt || r.createdAt, promo) };
    });
  }
  const rows = await PromoRedemption.findAll({
    where: { promoId: promo.id },
    include: [{ model: User, as: 'user', attributes: attrs }],
    order: [['createdAt', 'DESC']],
  });
  return rows.map((r) => ({ id: r.id, at: r.createdAt, user: r.user, new: isNew(r.user, r.createdAt, promo) }));
}

/** Сколько новых людей привёл каждый код: { [promoId]: n } — одним запросом на вид. */
async function newPeopleCounts(promos) {
  const out = {};
  const planIds = promos.filter((p) => p.kind !== 'discount').map((p) => p.id);
  if (planIds.length) {
    const [rows] = await sequelize.query(`
      SELECT r.promo_id AS id, COUNT(*)::int AS n FROM promo_redemptions r
      JOIN users u ON u.id = r.user_id JOIN promos p ON p.id = r.promo_id
      WHERE r.promo_id IN (:ids) AND u.created_at >= p.created_at AND r.created_at - u.created_at <= interval '24 hours'
      GROUP BY r.promo_id`, { replacements: { ids: planIds } });
    rows.forEach((r) => { out[r.id] = r.n; });
  }
  const codes = promos.filter((p) => p.kind === 'discount').map((p) => p.code);
  if (codes.length) {
    const [rows] = await sequelize.query(`
      SELECT p.id, COUNT(DISTINCT c.client_id)::int AS n FROM consultations c
      JOIN promos p ON p.code = c.promo_code JOIN users u ON u.id = c.client_id
      WHERE c.promo_code IN (:codes) AND c.promo_reserved_at IS NOT NULL
        AND u.created_at >= p.created_at AND c.created_at - u.created_at <= interval '24 hours'
      GROUP BY p.id`, { replacements: { codes } });
    rows.forEach((r) => { out[r.id] = r.n; });
  }
  return out;
}

// Старое имя: код на план
const redeemPlanPromo = (rawCode, userId, role) => redeemPromo(rawCode, userId, role);

module.exports = {
  validatePromo, reservePromo, redeemPromo, redeemPlanPromo, generateCode, usersOf, newPeopleCounts,
  PLAN_RANK, KINDS, AUDIENCES, ALPHABET,
};
