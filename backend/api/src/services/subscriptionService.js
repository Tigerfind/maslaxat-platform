const { Op } = require('sequelize');
const { Subscription, Consultation } = require('../models');

// Сколько бесплатных консультаций в месяц даёт план
const PLAN_CONSULTATIONS = { free: 0, basic: 1, pro: 3 };

// Активный план пользователя (free, если подписки нет или истекла)
async function activePlan(userId) {
  const sub = await Subscription.findOne({ where: { userId } });
  if (!sub) return { plan: 'free', expiresAt: null, gift: false };
  const expired = sub.expiresAt && new Date(sub.expiresAt) < new Date();
  // Выдан админом или промокодом: только безлимит ИИ, без бесплатных консультаций
  // (решение владельца 21.12.2026: юристу за них никто бы не заплатил). null у старых строк = оплачен.
  const gift = Boolean(sub.source) && sub.source !== 'paid';
  return { plan: expired ? 'free' : sub.plan, expiresAt: sub.expiresAt, gift };
}

// Начало текущего календарного месяца
function startOfMonth() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
}

/**
 * Сколько подписочных бесплатных консультаций осталось у клиента в этом месяце.
 * @returns {{ plan, limit, used, remaining }}
 */
async function computeSubscriptionBenefit(userId, opts = {}) {
  // opts.transaction — чтобы пересчёт шёл на той же транзакции, что и advisory-lock
  // при бронировании (re-check внутри лока). Read-only вызовы — без аргумента.
  const transaction = opts.transaction;
  const { plan, gift } = await activePlan(userId);
  const limit = gift ? 0 : PLAN_CONSULTATIONS[plan] || 0;
  if (limit === 0) return { plan, limit: 0, used: 0, remaining: 0 };

  // Считаем уже использованные подписочные бесплатные брони этого месяца
  // (отменённые/отклонённые не в счёт — они возвращают лимит).
  const used = await Consultation.count({
    where: {
      clientId: userId,
      freeSource: 'subscription',
      status: { [Op.notIn]: ['cancelled', 'rejected', 'payment_expired'] },
      createdAt: { [Op.gte]: startOfMonth() },
    },
    transaction,
  });
  return { plan, limit, used, remaining: Math.max(0, limit - used) };
}

const PLAN_RANK = { free: 0, basic: 1, pro: 2 };

/**
 * Поставить план человеку без оплаты (админ или промокод).
 * days — срок в днях, null = бессрочно; until — точная дата (только админ).
 * extendOnly: не понижать и не укорачивать действующий план, тот же план — продлить с конца срока;
 *   вернёт null, если код ничего бы не дал.
 * plan 'free' = отключить подписку.
 */
async function setPlan(userId, plan, { days = null, until, source, extendOnly = false, transaction } = {}) {
  if (!(plan in PLAN_RANK)) throw new Error(`unknown plan ${plan}`);
  const sub = await Subscription.findOne({ where: { userId }, transaction, lock: transaction ? transaction.LOCK.UPDATE : undefined });
  const now = new Date();
  const live = sub && sub.plan !== 'free' && (!sub.expiresAt || new Date(sub.expiresAt) > now);
  let expiresAt = plan === 'free' ? null : until !== undefined ? until : days ? new Date(now.getTime() + days * 86400000) : null;
  if (extendOnly && live) {
    const rank = PLAN_RANK[sub.plan], want = PLAN_RANK[plan];
    if (rank > want || (rank === want && !sub.expiresAt)) return null;
    if (rank === want) expiresAt = days ? new Date(new Date(sub.expiresAt).getTime() + days * 86400000) : null;
  }
  const values = { plan, expiresAt, price: 0, source: plan === 'free' ? null : source };
  const row = sub ? await sub.update(values, { transaction }) : await Subscription.create({ userId, ...values }, { transaction });
  return { plan: row.plan, expiresAt: row.expiresAt };
}

module.exports = { computeSubscriptionBenefit, activePlan, setPlan, PLAN_RANK, PLAN_CONSULTATIONS };
