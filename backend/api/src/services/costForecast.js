const { Op } = require('sequelize');
const { LawyerProfile, Matter, TimeEntry, Invoice, User, sequelize } = require('../models');

const MIN_SIMILAR = 3; // на одном-двух чужих делах вилку не строим: неточно и видно, чьи они

// Консультация хранит код области, профиль юриста и разбор ИИ — русское название (frontend/src/constants/specializations)
const AREAS = {
  civil: 'Гражданское право', family: 'Семейное право', criminal: 'Уголовное право', corporate: 'Корпоративное право',
  commercial: 'Коммерческое право', labor: 'Трудовое право', tax: 'Налоговое право', administrative: 'Административное право',
  land: 'Земельное право', ip: 'Интеллектуальная собственность', housing: 'Жилищное право', insurance: 'Страховое право',
};
const areaName = (value) => AREAS[value] || value || null;

const percentile = (sorted, p) => {
  const at = (sorted.length - 1) * p;
  const low = Math.floor(at);
  return sorted[low] + ((sorted[low + 1] ?? sorted[low]) - sorted[low]) * (at - low);
};
const spread = (values) => {
  const sorted = values.filter((v) => v > 0).sort((a, b) => a - b);
  return sorted.length ? { n: sorted.length, from: percentile(sorted, 0.25), to: percentile(sorted, 0.75) } : null;
};
const inCategory = (category) => (category ? { category } : {});

/** Часы из разбора ИИ: этапы складывает код, а не модель. */
const effortHours = (effort) => {
  const stages = (effort?.stages || [])
    .map((s) => ({ name: s.name, hoursFrom: Math.max(0, Math.min(s.hoursFrom, s.hoursTo)), hoursTo: Math.max(s.hoursFrom, s.hoursTo) }))
    .filter((s) => s.hoursTo > 0);
  const sum = (key) => stages.reduce((total, s) => total + s[key], 0);
  return stages.length ? { stages, from: sum('hoursFrom'), to: sum('hoursTo') } : null;
};

const minutesOf = async (matterIds) => (matterIds.length ? TimeEntry.findAll({
  where: { matterId: matterIds, paidApart: false, minutes: { [Op.ne]: null } },
  attributes: ['matterId', [sequelize.fn('SUM', sequelize.col('minutes')), 'total']], group: ['matter_id'], raw: true,
}) : []);

/** Сколько клиент уже потратил: часы и оплаченные счета. where — условие на дела. */
const spent = async (where) => {
  const matters = await Matter.findAll({ where, attributes: ['id'], raw: true });
  const ids = matters.map((m) => m.id);
  const minutes = (await minutesOf(ids)).reduce((sum, row) => sum + Number(row.total), 0);
  const paid = ids.length ? await Invoice.sum('amount', { where: { matterId: ids, status: 'paid' } }) : 0;
  return { matters: ids.length, minutes, paid: paid || 0 };
};

/**
 * Во что обойдётся дело. Часы — по похожим закрытым делам платформы, пока их мало — по оценке ИИ.
 * Деньги считает код: часы × реальные ставки юристов этой области (или rate, если ставка уже известна).
 */
const forecast = async ({ category, effort, rate }) => {
  const closed = await Matter.findAll({ where: { status: 'closed', ...inCategory(category) }, attributes: ['id'], raw: true, limit: 200, order: [['closedAt', 'DESC']] });
  const similar = category ? spread((await minutesOf(closed.map((m) => m.id))).map((r) => Number(r.total) / 60)) : null;
  const ai = effortHours(effort);
  const enough = similar && similar.n >= MIN_SIMILAR;
  const hours = enough ? similar : ai;
  if (!hours) return null;

  const hourly = (p) => Number(p.durationPrices?.['60']) || p.price;
  const profiles = (where) => LawyerProfile.findAll({
    where: { verificationStatus: 'approved', isAvailable: true, ...where }, attributes: ['price', 'durationPrices'],
    include: [{ model: User, as: 'user', attributes: [], where: { isActive: true } }],
  });
  let rates = rate ? { from: rate, to: rate } : spread((category ? await profiles({ specializations: { [Op.overlap]: [category] } }) : []).map(hourly));
  rates ||= spread((await profiles({})).map(hourly));

  const hoursFrom = Math.max(1, Math.round(hours.from));
  const hoursTo = Math.max(hoursFrom, Math.ceil(hours.to));
  const round = (sum) => Math.round(sum / 10000) * 10000;
  return {
    basis: enough ? 'similar' : 'ai',
    similar: enough ? similar.n : 0,
    hoursFrom,
    hoursTo,
    stages: enough ? [] : ai.stages,
    why: effort?.why || '',
    rateFrom: rates && Math.round(rates.from),
    rateTo: rates && Math.round(rates.to),
    moneyFrom: rates && round(hoursFrom * rates.from),
    moneyTo: rates && round(hoursTo * rates.to),
  };
};

/** Те же цифры словами для чата с ИИ: он пересказывает их, а не придумывает. */
const costNote = async (clientCase) => {
  const { category, effort } = clientCase.analysis || {};
  const [plan, here, all] = await Promise.all([
    forecast({ category, effort }), spent({ clientCaseId: clientCase.id }), spent({ clientId: clientCase.clientId, status: ['active', 'closed'] }),
  ]);
  const h = (minutes) => `${Math.round(minutes / 6) / 10} ч`;
  return [
    'Расходы на юриста. Эти цифры посчитала программа: если человек спросит о цене, называй только их.',
    plan && `Прогноз: ${plan.hoursFrom}–${plan.hoursTo} ч${plan.moneyTo ? `, ${plan.moneyFrom}–${plan.moneyTo} сум` : ''} (${plan.basis === 'similar' ? `по ${plan.similar} похожим закрытым делам` : 'оценка ИИ, похожих закрытых дел пока мало'}).`,
    here.matters > 0 && `На это дело уже потрачено ${h(here.minutes)}, оплачено ${here.paid} сум.`,
    all.matters > 0 && `Всего на дела с юристами платформы: ${h(all.minutes)}, оплачено ${all.paid} сум.`,
    !plan && !all.matters && 'Прогноза и прошлых трат пока нет.',
  ].filter(Boolean).join('\n');
};

module.exports = { areaName, costNote, effortHours, forecast, spent, MIN_SIMILAR };
