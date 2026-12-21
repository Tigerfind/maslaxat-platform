const { Promo, PromoRedemption, sequelize } = require('../models');
const { setPlan, PLAN_RANK } = require('./subscriptionService');

/**
 * Проверяет промокод на сумму заказа. Возвращает единый результат для эндпоинта
 * валидации и для применения при брони (серверу нельзя доверять клиентской скидке).
 *
 * @returns {Promise<{valid:boolean, reason?:string, code?:string,
 *   discountPercent?:number, discountAmount?:number, minAmount?:number, promo?:object}>}
 */
async function validatePromo(rawCode, amount) {
  if (!rawCode || !String(rawCode).trim()) return { valid: false, reason: 'empty' };
  const code = String(rawCode).trim().toUpperCase();

  const promo = await Promo.findOne({ where: { code, plan: null } });
  if (!promo || !promo.isActive) return { valid: false, reason: 'notfound' };
  if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) return { valid: false, reason: 'expired' };
  if (promo.usageLimit != null && promo.usedCount >= promo.usageLimit) return { valid: false, reason: 'limit' };

  const amt = Number(amount) || 0;
  if (amt < (promo.minAmount || 0)) {
    return { valid: false, reason: 'min', minAmount: promo.minAmount };
  }

  const discountAmount = Math.round((amt * promo.discountPercent) / 100);
  return {
    valid: true,
    code: promo.code,
    discountPercent: promo.discountPercent,
    discountAmount,
    promo,
  };
}

async function reservePromo(rawCode, amount, transaction) {
  if (!rawCode || !String(rawCode).trim()) return { valid: false, reason: 'empty' };
  const code = String(rawCode).trim().toUpperCase();
  const promo = await Promo.findOne({ where: { code, plan: null }, transaction, lock: transaction.LOCK.UPDATE });
  if (!promo || !promo.isActive) return { valid: false, reason: 'notfound' };
  if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) return { valid: false, reason: 'expired' };
  if (promo.usageLimit != null && promo.usedCount >= promo.usageLimit) return { valid: false, reason: 'limit' };
  const amt = Number(amount) || 0;
  if (amt < (promo.minAmount || 0)) return { valid: false, reason: 'min', minAmount: promo.minAmount };
  const discountAmount = Math.round((amt * promo.discountPercent) / 100);
  await promo.increment('usedCount', { by: 1, transaction });
  return { valid: true, code: promo.code, discountPercent: promo.discountPercent, discountAmount, promo };
}

/**
 * Код на план: один раз на человека, без оплаты. План не понижается: у кого уже
 * действует план выше (или тот же бессрочно), код отклоняется; тот же план продлевается с конца срока.
 * @returns {{valid:false, reason} | {valid:true, plan, expiresAt}}
 */
async function redeemPlanPromo(rawCode, userId) {
  const code = String(rawCode || '').trim().toUpperCase();
  if (!code) return { valid: false, reason: 'empty' };
  return sequelize.transaction(async (transaction) => {
    const promo = await Promo.findOne({ where: { code }, transaction, lock: transaction.LOCK.UPDATE });
    if (!promo || !promo.isActive || !promo.plan) return { valid: false, reason: 'notfound' };
    if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) return { valid: false, reason: 'expired' };
    if (promo.usageLimit != null && promo.usedCount >= promo.usageLimit) return { valid: false, reason: 'limit' };
    if (await PromoRedemption.findOne({ where: { promoId: promo.id, userId }, transaction })) return { valid: false, reason: 'used' };
    const result = await setPlan(userId, promo.plan, { days: promo.planDays, source: `promo:${promo.code}`, extendOnly: true, transaction });
    if (!result) return { valid: false, reason: 'better' };
    await PromoRedemption.create({ promoId: promo.id, userId }, { transaction });
    await promo.increment('usedCount', { by: 1, transaction });
    return { valid: true, plan: result.plan, expiresAt: result.expiresAt };
  });
}

module.exports = { validatePromo, reservePromo, redeemPlanPromo, PLAN_RANK };
