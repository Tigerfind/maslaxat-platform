const { Op } = require('sequelize');
const { Consultation, SheetRequest, User } = require('../models');
const { createNotification } = require('./notificationService');
const { sendMail } = require('./emailService');
const logger = require('../config/logger');

const WINDOWS = [
  { minutes: 24 * 60, lowerMinutes: 60, field: 'reminder24Sent', label: '24 часа' },
  { minutes: 60, lowerMinutes: 15, telegram: false, field: 'reminderSent', label: '1 час' },
  { minutes: 15, lowerMinutes: 0, field: 'reminder10Sent', label: '15 минут' },
];

async function sendReminder(user, partnerName, consultation, { label, telegram }) {
  if (!user) return;
  const timezone = consultation.scheduleTimezone || 'Asia/Tashkent';
  const displayedStart = new Date(consultation.scheduledStartAt).toLocaleString('ru-RU', {
    timeZone: timezone, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  await createNotification(user.id, 'consultation_reminder', `Консультация через ${label}`, `Консультация с ${partnerName}: ${displayedStart} (${timezone})`, { consultationId: consultation.id, startsAt: consultation.scheduledStartAt }, { telegram });
  if (user.email && user.settings?.emailNotifications !== false) await sendMail({
    to: user.email, subject: `Напоминание: консультация через ${label} — MaslaXat`,
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;color:#2D2D2D"><h2>Скоро консультация</h2><p>Консультация с <b>${partnerName}</b> начнётся через ${label}: <b>${displayedStart} (${timezone})</b>.</p><p>Ссылка доступна только после входа в кабинет.</p></div>`,
  });
}

async function processWindow(window, now) {
  const target = new Date(now.getTime() + window.minutes * 60000);
  const tolerance = window.minutes === 15 ? 2 : 6;
  const candidates = await Consultation.findAll({
    where: {
      status: { [Op.in]: ['accepted', 'pending'] }, [window.field]: false,
      scheduledStartAt: { [Op.gt]: new Date(now.getTime() + window.lowerMinutes * 60000), [Op.lte]: new Date(target.getTime() + tolerance * 60000) },
    },
    include: [{ model: User, as: 'client', attributes: ['id', 'name', 'email', 'settings'] }, { model: User, as: 'lawyer', attributes: ['id', 'name', 'email', 'settings'] }],
  });
  let sent = 0;
  for (const consultation of candidates) {
    const [claimed] = await Consultation.update({ [window.field]: true }, { where: {
      id: consultation.id, [window.field]: false, status: { [Op.in]: ['accepted', 'pending'] },
      scheduledStartAt: consultation.scheduledStartAt,
    } });
    if (!claimed) continue;
    try {
      await Promise.allSettled([
        sendReminder(consultation.client, consultation.lawyer?.name || 'юристом', consultation, window),
        sendReminder(consultation.lawyer, consultation.client?.name || 'клиентом', consultation, window),
      ]);
      sent += 1;
    } catch (error) { logger.error('[Reminder] item failed', { consultationId: consultation.id, code: error.code, message: error.message }); }
  }
  return sent;
}

async function checkUpcomingReminders() {
  const now = new Date();
  const results = await Promise.all(WINDOWS.map((window) => processWindow(window, now).catch((error) => {
    logger.error('[Reminder] check failed', { window: window.minutes, code: error.code, message: error.message }); return 0;
  })));
  return results.reduce((sum, value) => sum + value, 0);
}

/** Лист ждёт клиента три дня — одно напоминание; юрист видит в списке, что напомнили. */
async function remindSheets(now = new Date()) {
  const waiting = await SheetRequest.findAll({
    where: { status: 'sent', remindedAt: null, createdAt: { [Op.lte]: new Date(now.getTime() - 3 * 24 * 3600 * 1000) } },
    include: [{ model: User, as: 'lawyer', attributes: ['id', 'name'] }], limit: 100,
  });
  let sent = 0;
  for (const sheet of waiting) {
    const [claimed] = await SheetRequest.update({ remindedAt: now }, { where: { id: sheet.id, status: 'sent', remindedAt: null } });
    if (!claimed) continue;
    try {
      await createNotification(sheet.clientId, 'sheet_request', 'Документ ждёт вас третий день', `${sheet.lawyer?.name || 'Юрист'} ждёт «${sheet.title}»: осталось вписать недостающее`, { matterId: sheet.matterId, sheetId: sheet.id, reminder: true });
      sent += 1;
    } catch (error) { logger.error('[Reminder] sheet failed', { sheetId: sheet.id, message: error.message }); }
  }
  return sent;
}

let reportsDone = null; // месяц, за который этот процесс уже всё разослал

/**
 * С первого по третье число клиент получает PDF за прошлый месяц от каждого юриста, который по его делам работал; один раз.
 * Три дня — запас на случай, если первого сервер не работал. Месяц без записанных работ отчёта не даёт.
 * shortcut: от двух экземпляров сервера сразу защиты нет (возможен дубль файла), при масштабировании обернуть общим замком.
 */
async function sendMonthlyReports(now = new Date()) {
  const { LawyerProfile, Matter, Notification, TimeEntry } = require('../models');
  const local = new Date(now.getTime() + 5 * 3600000); // Ташкент
  if (local.getUTCDate() > 3) return 0;
  const from = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 1, 1);
  const month = new Date(from).toISOString().slice(0, 7);
  if (reportsDone === month) return 0;
  const worked = await TimeEntry.findAll({
    where: { minutes: { [Op.ne]: null }, startedAt: { [Op.gte]: new Date(from - 5 * 3600000), [Op.lt]: new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 5 * 3600000) } },
    attributes: ['matterId'], group: ['matterId'], raw: true,
  });
  const matters = await Matter.findAll({ where: { id: worked.map((e) => e.matterId) }, attributes: ['lawyerId', 'clientId'], raw: true });
  const already = new Set((await Notification.findAll({ where: { type: 'client_report', metadata: { auto: month } }, attributes: ['userId', 'metadata'] })).map((n) => `${n.metadata.by}:${n.userId}`));
  const off = new Set((await LawyerProfile.findAll({ where: { userId: [...new Set(matters.map((m) => m.lawyerId))], autoReports: false }, attributes: ['userId'], raw: true })).map((p) => p.userId));
  const pairs = [...new Set(matters.filter((m) => !off.has(m.lawyerId)).map((m) => `${m.lawyerId}:${m.clientId}`))].filter((pair) => !already.has(pair));
  const lawyers = new Map((await User.findAll({ where: { id: [...new Set(pairs.map((p) => p.split(':')[0]))] }, attributes: ['id', 'name', 'role'] })).map((u) => [u.id, u]));
  const perLawyer = new Map();
  let failed = 0;
  for (const pair of pairs) {
    const [lawyerId, clientId] = pair.split(':');
    try {
      await require('./matterService').sendReport(lawyers.get(lawyerId), clientId, month, { auto: true });
      perLawyer.set(lawyerId, (perLawyer.get(lawyerId) || 0) + 1);
    } catch (error) { failed += 1; logger.error('[Reminder] monthly report failed', { lawyerId, clientId, message: error.message }); }
  }
  // Юрист знает, что ушло от его имени
  for (const [lawyerId, count] of perLawyer) {
    await createNotification(lawyerId, 'client_report_sent', 'Отчёты за прошлый месяц ушли клиентам', `Клиентов: ${count}. Файлы лежат у них в документах. Отключить можно в профиле`, { month }).catch(() => {});
  }
  if (!failed) reportsDone = month;
  return pairs.length - failed;
}

/**
 * С 28-го числа юрист один раз узнаёт, что первого клиентам уйдут отчёты: есть время поправить записи.
 */
async function previewMonthlyReports(now = new Date()) {
  const { LawyerProfile, Notification, TimeEntry } = require('../models');
  const local = new Date(now.getTime() + 5 * 3600000);
  if (local.getUTCDate() < 28) return 0;
  const month = local.toISOString().slice(0, 7);
  const from = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 5 * 3600000);
  const worked = [...new Set((await TimeEntry.findAll({ where: { minutes: { [Op.ne]: null }, startedAt: { [Op.gte]: from } }, attributes: ['lawyerId'], group: ['lawyerId'], raw: true })).map((e) => e.lawyerId))];
  if (!worked.length) return 0;
  const skip = new Set([
    ...(await LawyerProfile.findAll({ where: { userId: worked, autoReports: false }, attributes: ['userId'], raw: true })).map((p) => p.userId),
    ...(await Notification.findAll({ where: { userId: worked, type: 'client_report_preview', metadata: { month } }, attributes: ['userId'], raw: true })).map((n) => n.userId),
  ]);
  let told = 0;
  for (const lawyerId of worked.filter((id) => !skip.has(id))) {
    await createNotification(lawyerId, 'client_report_preview', 'Первого числа клиентам уйдут отчёты', 'Проверьте записи работ за этот месяц: клиенты увидят их в отчёте', { month });
    told += 1;
  }
  return told;
}

/**
 * Беседы с ИИ стираются сами, если человек выбрал срок хранения: через 30 или 90 дней после последнего сообщения.
 * Беседа, привязанная к делу, остаётся: она часть дела.
 */
/** Беседы человека, которые сотрёт срок в days дней: и для самой чистки, и для предупреждения перед выбором срока. */
async function staleChats(userId, days, now = new Date()) {
  const { AIConversation, AIMessage, ClientCase } = require('../models');
  const cutoff = now.getTime() - days * 864e5;
  const talks = await AIConversation.findAll({ where: { userId }, attributes: ['id', 'createdAt'], include: [{ model: AIMessage, as: 'messages', attributes: ['createdAt'] }] });
  const inCase = new Set((await ClientCase.findAll({ where: { clientId: userId, conversationId: talks.map((t) => t.id) }, attributes: ['conversationId'], raw: true })).map((c) => c.conversationId));
  return talks.filter((t) => !inCase.has(t.id) && Math.max(new Date(t.createdAt).getTime(), ...t.messages.map((m) => new Date(m.createdAt).getTime())) < cutoff).map((t) => t.id);
}

async function purgeOldChats(now = new Date()) {
  const { AIConversation, AIMessage, sequelize } = require('../models');
  const users = await User.findAll({ where: sequelize.literal("(settings->>'aiRetentionDays') IN ('30','90')"), attributes: ['id', 'settings'] });
  let removed = 0;
  for (const user of users) {
    const old = await staleChats(user.id, Number(user.settings.aiRetentionDays), now);
    if (!old.length) continue;
    await AIMessage.destroy({ where: { conversationId: old } });
    removed += await AIConversation.destroy({ where: { id: old } });
  }
  return removed;
}

function startReminderJob() {
  const tick = () => {
    checkUpcomingReminders();
    remindSheets().catch((error) => logger.error('[Reminder] sheets failed', { message: error.message }));
    sendMonthlyReports().catch((error) => logger.error('[Reminder] monthly reports failed', { message: error.message }));
    previewMonthlyReports().catch((error) => logger.error('[Reminder] report preview failed', { message: error.message }));
    purgeOldChats().catch((error) => logger.error('[Reminder] chat purge failed', { message: error.message }));
  };
  const timer = setInterval(tick, 5 * 60 * 1000); timer.unref?.();
  setTimeout(tick, 15000).unref?.();
  logger.info('[Reminder] Job started', { windows: WINDOWS.map((item) => item.minutes) });
}

module.exports = { WINDOWS, checkUpcomingReminders, remindSheets, previewMonthlyReports, purgeOldChats, sendMonthlyReports, staleChats, startReminderJob };
