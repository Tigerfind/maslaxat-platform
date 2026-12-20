const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { Op } = require('sequelize');
const logger = require('../config/logger');
const { getRedis } = require('../config/redis');
const { User, ClientCase, CaseAuditEvent, Consultation, Document, CaseDocument } = require('../models');
const { DOCUMENT_EXTENSIONS, assertFileMatches, createWithinUploadQuota, safeOriginalName } = require('./uploadSecurity');
const consultationPolicy = require('./consultationPolicy');

// Файл, присланный боту, ложится в досье: клиенту — в документы и выбранное дело, юристу — в документы консультации.
// Скачиваем из Telegram только после выбора места: передумал — ничего не хранится.

const MAX = Number(process.env.MAX_FILE_SIZE) || 10 * 1024 * 1024; // как при загрузке на сайте; Telegram отдаёт ботам до 20 МБ
const KEEP = 30 * 60; // сколько ждём выбора места
const uploadDir = () => process.env.UPLOAD_DIR || './uploads';
const pendingKey = (token) => `tg:file:${token}`;

/** Что за файл в сообщении: документ или фото (берём самое крупное). */
const fileOf = (message) => {
  if (message.document) return { id: message.document.file_id, name: safeOriginalName(message.document.file_name || 'document'), size: message.document.file_size || 0 };
  const photo = message.photo?.at(-1);
  if (photo) return { id: photo.file_id, name: `Фото ${new Date((message.date || Date.now() / 1000) * 1000).toISOString().slice(0, 10)}.jpg`, size: photo.file_size || 0 };
  return null;
};

/** Куда можно положить: клиенту — его открытые дела, юристу — консультации, где ещё можно добавлять документы. */
async function placesFor(user) {
  if (user.role === 'lawyer') {
    const consultations = await Consultation.findAll({
      where: { lawyerId: user.id, archivedAt: null }, order: [['updatedAt', 'DESC']], limit: 20,
      include: [{ model: User, as: 'client', attributes: ['name'] }],
    });
    return consultations.filter(consultationPolicy.isWritable).slice(0, 4).map((c) => ({ key: `k${c.id}`, title: c.client?.name || 'Клиент' }));
  }
  const cases = await ClientCase.findAll({ where: { clientId: user.id, archivedAt: null, status: { [Op.notIn]: ['archived', 'closed'] } }, order: [['updatedAt', 'DESC']], limit: 4 });
  return cases.map((c) => ({ key: `c${c.id}`, title: c.title }));
}

const short = (text, n = 40) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

/** Человек прислал файл: спросить, куда положить. Возвращает ответ на вебхук. */
async function offer(message, { t, answer, opens }) {
  const file = fileOf(message);
  const user = await User.findOne({ where: { telegramId: String(message.from.id) } });
  if (!user || user.role === 'admin') return answer(t.needLink, opens(t.toSettings, '/tg?open=settings'));
  if (!DOCUMENT_EXTENSIONS.includes(path.extname(file.name).toLowerCase())) return answer(t.badType);
  if (file.size > MAX) return answer(t.tooBig(Math.round(MAX / 1024 / 1024)));
  const redis = getRedis();
  if (!redis) return answer(t.noFiles, opens(t.open, '/tg'));

  const token = crypto.randomBytes(9).toString('base64url');
  await redis.set(pendingKey(token), JSON.stringify({ userId: user.id, telegramId: String(message.from.id), file }), { EX: KEEP });
  const places = [...await placesFor(user), { key: 'n', title: user.role === 'lawyer' ? t.myDocs : t.noCase }];
  return {
    method: 'sendMessage', chat_id: message.chat.id, text: t.where(file.name),
    reply_markup: { inline_keyboard: places.map((p) => [{ text: short(p.title), callback_data: `f:${token}:${p.key}` }]) },
  };
}

/** Скачать файл из Telegram во временный путь; проверка формата — по содержимому, как на сайте. */
async function download(file, call) {
  const { file_path: remote } = await call('getFile', { file_id: file.id });
  const local = path.join(uploadDir(), `tg-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${path.extname(file.name).toLowerCase()}`);
  try {
    const { data } = await axios.get(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${remote}`, { responseType: 'arraybuffer', timeout: 30000, maxContentLength: MAX + 1 });
    if (data.byteLength > MAX) throw new Error('TOO_BIG');
    await fs.promises.mkdir(uploadDir(), { recursive: true });
    await fs.promises.writeFile(local, Buffer.from(data));
    await assertFileMatches({ originalname: file.name, path: local, size: data.byteLength }, DOCUMENT_EXTENSIONS);
    return { path: local, size: data.byteLength };
  } catch (err) {
    await fs.promises.unlink(local).catch(() => {});
    // Без исходной ошибки: в адресе запроса токен бота
    throw Object.assign(new Error(err.message?.startsWith('INVALID') || err.message === 'TOO_BIG' ? err.message : 'DOWNLOAD_FAILED'), { userFacing: true });
  }
}

/** Положить скачанный файл. Вернёт { text, buttons } для сообщения или бросит ошибку с userFacing. */
async function store(user, key, file, saved, ctx) {
  try {
    return await put(user, key, file, saved, ctx);
  } catch (err) {
    await fs.promises.unlink(saved.path).catch(() => {});
    throw err;
  }
}

async function put(user, key, file, saved, { t, opens }) {
  const type = path.extname(file.name).replace('.', '').toUpperCase();
  const refuse = (text) => { fs.promises.unlink(saved.path).catch(() => {}); return { text }; };

  if (key.startsWith('k') && user.role === 'lawyer') {
    const consultation = await Consultation.findOne({ where: { id: key.slice(1), lawyerId: user.id }, include: [{ model: User, as: 'client', attributes: ['name'] }] });
    if (!consultationPolicy.isWritable(consultation)) return refuse(t.placeGone);
    const doc = await createWithinUploadQuota({
      Model: CaseDocument, where: { consultationId: consultation.id }, maxFiles: 50, maxBytes: 100 * 1024 * 1024,
      values: { consultationId: consultation.id, uploaderId: user.id, name: file.name, path: saved.path, mimeType: null, size: saved.size },
    });
    if (!doc) return refuse(t.full);
    require('./notificationService').createNotification(consultation.clientId, 'case_document', 'Новый документ по делу', `${user.name} добавил документ: ${doc.name}`, { consultationId: consultation.id }).catch(() => {}); // сама ловит ошибки, а это на всякий случай
    return { text: t.saved(file.name, consultation.client?.name || ''), buttons: [opens(t.open, `/tg?to=/consultations/chat/${consultation.id}`)] };
  }

  let clientCase = null;
  if (key.startsWith('c')) {
    clientCase = await ClientCase.findOne({ where: { id: key.slice(1), clientId: user.id, archivedAt: null, status: { [Op.notIn]: ['archived', 'closed'] } } });
    if (!clientCase) return refuse(t.placeGone);
  }
  const doc = await createWithinUploadQuota({
    Model: Document, where: { userId: user.id }, maxFiles: 100, maxBytes: 250 * 1024 * 1024,
    values: { userId: user.id, name: file.name, type, size: saved.size, path: saved.path, status: 'pending', clientCaseId: clientCase?.id || null },
  });
  if (!doc) return refuse(t.full);
  if (clientCase) await CaseAuditEvent.create({ clientCaseId: clientCase.id, actorUserId: user.id, eventType: 'document_linked', metadata: { documentId: doc.id, source: 'telegram' } }).catch((err) => logger.error(`[Telegram] audit: ${err.message}`));
  return {
    text: t.saved(file.name, clientCase?.title || (user.role === 'lawyer' ? t.myDocs : t.docsPlace)),
    buttons: [{ text: t.analyze, callback_data: `a:${doc.id}` }, opens(t.open, clientCase ? `/tg?to=/cases/${clientCase.id}` : '/tg?to=/documents')],
  };
}

/** Нажата кнопка «куда положить». Сразу отвечаем Telegram, скачивание и запись — следом. */
async function choose(query, data, ctx) {
  const [, token, key] = data.split(':');
  const redis = getRedis();
  const raw = redis && await redis.getDel(pendingKey(token));
  const pending = raw && JSON.parse(raw);
  if (!pending || pending.telegramId !== String(query.from.id)) return { method: 'answerCallbackQuery', callback_query_id: query.id, text: ctx.t.stale, show_alert: true };

  const where = { chat_id: query.message.chat.id, message_id: query.message.message_id };
  const show = ({ text, buttons = [] }) => ctx.call('editMessageText', { ...where, text, reply_markup: { inline_keyboard: buttons.map((b) => [b]) } });
  (async () => {
    await show({ text: ctx.t.saving(pending.file.name) });
    const user = await User.findByPk(pending.userId);
    if (user?.telegramId !== pending.telegramId) return show({ text: ctx.t.placeGone });
    let saved;
    try { saved = await download(pending.file, ctx.call); } catch (err) {
      return show({ text: err.message?.startsWith('INVALID') ? ctx.t.badType : ctx.t.failed });
    }
    return show(await store(user, key, pending.file, saved, ctx));
  })().catch((err) => { logger.error(`[Telegram] file: ${err.message}`); show({ text: ctx.t.failed }).catch(() => {}); });
  return { method: 'answerCallbackQuery', callback_query_id: query.id };
}

const bullet = (items) => items.slice(0, 3).map((r) => `• ${short(String(r), 220)}`).join('\n');

/** Нажата «Разобрать»: тот же разбор, что на сайте, и тот же дневной лимит. */
async function analyze(query, data, ctx) {
  const { t } = ctx;
  const done = (text, alert = false) => ({ method: 'answerCallbackQuery', callback_query_id: query.id, text, show_alert: alert });
  const user = await User.findOne({ where: { telegramId: String(query.from.id) } });
  const doc = user && await Document.findOne({ where: { id: data.slice(2), userId: user.id } });
  if (!doc) return done(t.placeGone, true);
  const chat = query.message.chat.id;
  const opensDoc = ctx.opens(t.open, doc.clientCaseId ? `/tg?to=/cases/${doc.clientCaseId}` : '/tg?to=/documents');
  const send = (text) => ctx.call('sendMessage', { chat_id: chat, text, reply_markup: { inline_keyboard: [[opensDoc]] } });
  const report = (r) => t.result(doc.name, r) + (r.risks?.length ? `\n\n${bullet(r.risks)}${r.risks.length > 3 ? `\n${t.more(r.risks.length - 3)}` : ''}` : '');
  if (doc.aiAnalysis) { send(report(doc.aiAnalysis)).catch(() => {}); return done(); }

  // Два нажатия подряд — один разбор и один списанный вопрос
  const redis = getRedis();
  if (!redis) return done(t.noFiles, true);
  if (!await redis.set(`tg:an:${doc.id}`, '1', { NX: true, EX: 900 })) return done(t.analyzing);
  const slot = await require('../middleware/aiLimit').reserveAi(user.id);
  if (!slot.ok) { redis.del(`tg:an:${doc.id}`).catch(() => {}); return done(t.limit, true); }
  (async () => {
    let result;
    try {
      result = await require('./legalAi').analyzeDocument({ path: doc.path, name: doc.name });
      await doc.update({ aiAnalysis: result, status: result.score >= 80 ? 'verified' : result.score >= 50 ? 'issues' : 'rejected' });
    } catch (err) {
      slot.refund(); // как на сайте: неудачный разбор вопрос не тратит
      logger.error(`[Telegram] analyze: ${err.message}`);
      result = null;
    } finally { redis.del(`tg:an:${doc.id}`).catch(() => {}); }
    await send(result ? report(result) : t.failed);
  })().catch(() => {});
  return done(t.analyzing);
}

/** Нажатая кнопка под сообщением бота. */
function onButton(query, ctx) {
  const data = String(query.data || '');
  if (data.startsWith('f:')) return choose(query, data, ctx);
  if (data.startsWith('a:')) return analyze(query, data, ctx);
  return { method: 'answerCallbackQuery', callback_query_id: query.id };
}

module.exports = { offer, onButton, fileOf };
