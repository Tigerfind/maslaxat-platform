const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const axios = require('axios');
const { Op } = require('sequelize');
const logger = require('../config/logger');
const { getRedis } = require('../config/redis');
const { sequelize, User, ClientCase, CaseAuditEvent, CaseDeadline, DeadlineReminder, Consultation, Document, CaseDocument, Matter } = require('../models');
const { DOCUMENT_EXTENSIONS, assertFileMatches, createWithinUploadQuota, safeOriginalName } = require('./uploadSecurity');
const consultationPolicy = require('./consultationPolicy');

// Файл, присланный боту, ложится в досье: клиенту — в документы и выбранное дело, юристу — в документы консультации.
// Скачиваем из Telegram только после выбора места: передумал — ничего не хранится.

const MAX = Number(process.env.MAX_FILE_SIZE) || 10 * 1024 * 1024; // как при загрузке на сайте; Telegram отдаёт ботам до 20 МБ
const KEEP = 30 * 60; // сколько ждём выбора места
const uploadDir = () => process.env.UPLOAD_DIR || './uploads';
const pendingKey = (token) => `tg:file:${token}`;
const namingKey = (telegramId) => `tg:naming:${telegramId}`; // ждём название нового дела сообщением
// Альбом приходит отдельными сообщениями: первое спрашивает «куда», остальные дописываются к нему
const albumKey = (chatId, groupId) => `tg:album:${chatId}:${groupId}`;
const moreKey = (token) => `tg:more:${token}`;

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

/** Кнопки «куда положить»: дела, новое дело, просто в документы. */
async function placeButtons(user, token, t) {
  const places = [...await placesFor(user), ...(user.role === 'lawyer' ? [] : [{ key: 'new', title: t.newCase }]), { key: 'n', title: user.role === 'lawyer' ? t.myDocs : t.noCase }];
  return places.map((p) => [{ text: short(p.title), callback_data: `f:${token}:${p.key}` }]);
}

/** Как назвать новое дело: имя файла, если оно что-то говорит, и частые темы. */
// Подпись к файлу («договор аренды, хочу расторгнуть») — лучший кандидат: её человек написал сам
const namesFor = (file, t, caption) => {
  const base = path.parse(file.name).name.trim();
  const said = String(caption || '').replace(/\s+/g, ' ').trim();
  const own = [
    said.length >= 2 && short(said, 60),
    base && !/^(фото \d|document$|scan|img|image|photo|dsc)/i.test(base) && short(base, 60),
  ].filter(Boolean);
  return [...new Set(own), ...t.topics];
};

/** Человек прислал файл: спросить, куда положить. Возвращает ответ на вебхук. */
async function offer(message, { t, answer, opens }) {
  const file = fileOf(message);
  const user = await User.findOne({ where: { telegramId: String(message.from.id) } });
  if (!user || user.role === 'admin') return answer(t.needLink, opens(t.toSettings, '/tg?open=settings'));
  const unfit = !DOCUMENT_EXTENSIONS.includes(path.extname(file.name).toLowerCase()) ? t.badType : file.size > MAX && t.tooBig(Math.round(MAX / 1024 / 1024));
  const redis = getRedis();
  const group = message.media_group_id && redis && albumKey(message.chat.id, message.media_group_id);

  const token = crypto.randomBytes(9).toString('base64url');
  if (group && !await redis.set(group, token, { NX: true, EX: KEEP })) {
    // Не первый файл альбома: дописываем к вопросу первого, отдельно не спрашиваем
    const first = await redis.get(group);
    if (first) { await redis.rPush(moreKey(first), JSON.stringify(unfit ? { skip: file.name } : file)); await redis.expire(moreKey(first), KEEP); }
    return null;
  }
  if (unfit) {
    if (group) await redis.del(group); // первый файл альбома не подошёл: следующий спросит сам
    return answer(unfit, opens(t.open, '/tg'));
  }
  if (!redis) return answer(t.noFiles, opens(t.open, '/tg'));
  await redis.set(pendingKey(token), JSON.stringify({ userId: user.id, telegramId: String(message.from.id), file, group, caption: message.caption ? String(message.caption).slice(0, 200) : undefined }), { EX: KEEP });
  return { method: 'sendMessage', chat_id: message.chat.id, text: group ? t.whereMany : t.where(file.name), reply_markup: { inline_keyboard: await placeButtons(user, token, t) } };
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
async function store(user, key, file, saved, ctx, title) {
  try {
    return await put(user, key, file, saved, ctx, title);
  } catch (err) {
    await fs.promises.unlink(saved.path).catch(() => {});
    throw err;
  }
}

async function put(user, key, file, saved, { t, opens }, title) {
  const type = path.extname(file.name).replace('.', '').toUpperCase();
  // Место кончилось — сразу кнопка туда, где можно удалить лишнее
  const refuse = (text) => { fs.promises.unlink(saved.path).catch(() => {}); return { text, buttons: text === t.full ? [opens(t.open, '/tg?to=/documents')] : [] }; };

  if (key.startsWith('k') && user.role === 'lawyer') {
    const consultation = await Consultation.findOne({ where: { id: key.slice(1), lawyerId: user.id }, include: [{ model: User, as: 'client', attributes: ['name'] }] });
    if (!consultationPolicy.isWritable(consultation)) return refuse(t.placeGone);
    const doc = await createWithinUploadQuota({
      Model: CaseDocument, where: { consultationId: consultation.id }, maxFiles: 50, maxBytes: 100 * 1024 * 1024,
      values: { consultationId: consultation.id, uploaderId: user.id, name: file.name, path: saved.path, mimeType: null, size: saved.size },
    });
    if (!doc) return refuse(t.full);
    // Альбом из десяти фото — одно уведомление клиенту, а не десять
    require('./notificationService').notifyOnce(consultation.clientId, 'case_document', 'Новый документ по делу', `${user.name} добавил документ: ${doc.name}`, { consultationId: consultation.id }, { consultationId: consultation.id })
      .catch((err) => logger.error(`[Telegram] notify: ${err.message}`));
    const open = opens(t.open, `/tg?to=/consultations/chat/${consultation.id}`);
    return { doc, place: consultation.client?.name || '', open, text: t.saved(file.name, consultation.client?.name || ''), buttons: [open] };
  }

  let clientCase = null;
  if (key === 'new') {
    // Название человек выбрал или написал; без него — по файлу. Переименовать можно на сайте
    clientCase = await sequelize.transaction(async (transaction) => {
      const made = await ClientCase.create({ clientId: user.id, title: short(title || path.parse(file.name).name || file.name, 200), status: 'collecting_documents' }, { transaction });
      await CaseAuditEvent.create({ clientCaseId: made.id, actorUserId: user.id, eventType: 'case_created', metadata: { status: made.status, source: 'telegram' } }, { transaction });
      return made;
    });
  } else if (key.startsWith('c')) {
    clientCase = await ClientCase.findOne({ where: { id: key.slice(1), clientId: user.id, archivedAt: null, status: { [Op.notIn]: ['archived', 'closed'] } } });
    if (!clientCase) return refuse(t.placeGone);
  }
  const doc = await createWithinUploadQuota({
    Model: Document, where: { userId: user.id }, maxFiles: 100, maxBytes: 250 * 1024 * 1024,
    values: { userId: user.id, name: file.name, type, size: saved.size, path: saved.path, status: 'pending', clientCaseId: clientCase?.id || null },
  });
  if (!doc) {
    if (key === 'new') await clientCase.destroy().catch(() => {}); // пустое дело без файла не оставляем
    return refuse(t.full);
  }
  if (clientCase) {
    await CaseAuditEvent.create({ clientCaseId: clientCase.id, actorUserId: user.id, eventType: 'document_linked', metadata: { documentId: doc.id, source: 'telegram' } }).catch((err) => logger.error(`[Telegram] audit: ${err.message}`));
    require('./notificationService').caseDocumentAdded(clientCase.id, user.name, doc.name);
  }
  const place = clientCase?.title || t.docsPlace;
  const open = opens(clientCase ? t.openCase : t.open, clientCase ? `/tg?to=/cases/${clientCase.id}` : '/tg?to=/documents');
  return {
    doc, place, open, caseId: clientCase?.id,
    text: `${clientCase ? t.saved(file.name, place) : t.savedLoose(file.name)}\n\n${t.next}`,
    buttons: [{ text: t.analyze, callback_data: `a:${doc.id}` }, { text: t.note, callback_data: `n:${doc.id}` }, open],
  };
}

/** Скачать и положить файл, показывая ход в сообщении where. fresh — сообщение уже говорит «кладу». */
async function save(pending, key, where, ctx, { title, fresh } = {}) {
  const show = ({ text, buttons = [] }) => ctx.call('editMessageText', { ...where, text, reply_markup: { inline_keyboard: buttons.map((b) => [b]) } });
  const files = [pending.file, ...(pending.more || [])];
  const stop = typing(ctx, where.chat_id, 'upload_document');
  try {
    if (!fresh) await show({ text: files.length > 1 ? ctx.t.savingMany(files.length) : ctx.t.saving(pending.file.name) });
    const user = await User.findByPk(pending.userId);
    if (user?.telegramId !== pending.telegramId) return show({ text: ctx.t.placeGone });
    if (files.length === 1) {
      let saved;
      try { saved = await download(pending.file, ctx.call); } catch (err) {
        return show({ text: err.message?.startsWith('INVALID') ? ctx.t.badType : ctx.t.failed, buttons: [ctx.opens(ctx.t.open, '/tg?to=/documents')] });
      }
      return show(await store(user, key, pending.file, saved, ctx, title));
    }
    // Альбом: все файлы в одно место; новое дело заводится первым файлом, остальные ложатся в него же
    let place = key;
    let last = null;
    let refused = null;
    const missed = [];
    for (const file of files) {
      if (file.skip || refused) { missed.push(file.skip || file.name); continue; }
      let saved;
      try { saved = await download(file, ctx.call); } catch { missed.push(file.name); continue; }
      const result = await store(user, place, file, saved, ctx, title);
      if (!result.doc) { refused = result.text; missed.push(file.name); continue; } // места нет или дело закрыли — дальше не пробуем
      last = result;
      if (result.caseId) place = `c${result.caseId}`;
    }
    if (!last) return show({ text: refused || ctx.t.failed });
    const saved = files.length - missed.length;
    return show({ text: [ctx.t.savedMany(saved, last.place), missed.length && ctx.t.missed(missed.map((n) => `«${n}»`).join(', ')), refused].filter(Boolean).join('\n\n'), buttons: [last.open] });
  } catch (err) {
    logger.error(`[Telegram] file: ${err.message}`);
    return show({ text: ctx.t.failed, buttons: [ctx.opens(ctx.t.open, '/tg?to=/documents')] }).catch(() => {});
  } finally { stop(); }
}

/** Ждущий файл по кнопке или сообщению: забираем один раз, чужой не отдаём. */
async function take(token, telegramId) {
  const redis = getRedis();
  const raw = redis && await redis.getDel(pendingKey(token));
  const pending = raw && JSON.parse(raw);
  if (pending?.telegramId !== String(telegramId)) return null;
  // Остаток альбома забираем вместе с первым файлом; файл, пришедший после выбора, спросит заново
  if (pending.group) await redis.del(pending.group);
  const more = (await redis.lRange(moreKey(token), 0, -1)).map((x) => JSON.parse(x));
  if (more.length) await redis.del(moreKey(token));
  return { ...pending, more: [...(pending.more || []), ...more] };
}

/** «Новое дело»: тот же вопрос превращается в «как назвать» — темы кнопками, своё название сообщением. */
async function askName(query, token, pending, ctx) {
  const { t } = ctx;
  const names = namesFor(pending.file, t, pending.caption);
  const where = { chat_id: query.message.chat.id, message_id: query.message.message_id };
  const redis = getRedis();
  await redis.set(pendingKey(token), JSON.stringify({ ...pending, names, ask: where }), { EX: KEEP });
  await redis.set(namingKey(pending.telegramId), token, { EX: KEEP });
  const own = names.length - t.topics.length; // свои варианты — по строке, темы — по две
  const pick = (i) => ({ text: i < own ? `«${names[i]}»` : names[i], callback_data: `t:${token}:${i}` });
  const rows = names.slice(0, own).map((_, i) => [pick(i)]);
  for (let i = own; i < names.length; i += 2) rows.push([pick(i), ...(names[i + 1] ? [pick(i + 1)] : [])]);
  rows.push([{ text: t.back, callback_data: `f:${token}:back` }]);
  await ctx.call('editMessageText', { ...where, text: pending.more?.length ? t.askNameMany : t.askName(pending.file.name), reply_markup: { inline_keyboard: rows } });
  return { method: 'answerCallbackQuery', callback_query_id: query.id };
}

/** Нажата кнопка «куда положить». Сразу отвечаем Telegram, скачивание и запись — следом. */
async function choose(query, data, ctx) {
  const [, token, key] = data.split(':');
  const pending = await take(token, query.from.id);
  if (!pending) return { method: 'answerCallbackQuery', callback_query_id: query.id, text: ctx.t.stale, show_alert: true };
  const redis = getRedis();
  await redis.del(namingKey(pending.telegramId));
  if (key === 'new') return askName(query, token, pending, ctx);
  const where = { chat_id: query.message.chat.id, message_id: query.message.message_id };
  if (key === 'back') {
    const user = await User.findByPk(pending.userId);
    await redis.set(pendingKey(token), JSON.stringify(pending), { EX: KEEP });
    await ctx.call('editMessageText', { ...where, text: pending.more?.length ? ctx.t.whereMany : ctx.t.where(pending.file.name), reply_markup: { inline_keyboard: await placeButtons(user, token, ctx.t) } });
    return { method: 'answerCallbackQuery', callback_query_id: query.id };
  }
  save(pending, key, where, ctx);
  return { method: 'answerCallbackQuery', callback_query_id: query.id };
}

/** Выбрана тема нового дела. */
async function chooseName(query, data, ctx) {
  const [, token, i] = data.split(':');
  const pending = await take(token, query.from.id);
  const title = pending?.names?.[Number(i)];
  if (!title) return { method: 'answerCallbackQuery', callback_query_id: query.id, text: ctx.t.stale, show_alert: true };
  await getRedis().del(namingKey(pending.telegramId));
  save(pending, 'new', { chat_id: query.message.chat.id, message_id: query.message.message_id }, ctx, { title });
  return { method: 'answerCallbackQuery', callback_query_id: query.id };
}

/** Человек написал название нового дела. undefined — название сейчас не ждём, сообщение не про это. */
async function named(message, ctx) {
  const redis = getRedis();
  const title = String(message.text || '').replace(/\s+/g, ' ').trim();
  const token = redis && title && !title.startsWith('/') && await redis.get(namingKey(message.from.id));
  if (!token) return undefined;
  const answer = (text) => ({ method: 'sendMessage', chat_id: message.chat.id, text });
  if (title.length < 2 || title.length > 120) return answer(ctx.t.nameBad);
  await redis.del(namingKey(message.from.id));
  const pending = await take(token, message.from.id);
  if (!pending) return answer(ctx.t.stale);
  (async () => {
    // Вопрос выше теряет кнопки и показывает выбор; ход и итог — новым сообщением под ответом человека
    await ctx.call('editMessageText', { ...pending.ask, text: ctx.t.namedAs(title), reply_markup: { inline_keyboard: [] } }).catch(() => {});
    const sent = await ctx.call('sendMessage', { chat_id: message.chat.id, text: pending.more?.length ? ctx.t.savingMany(pending.more.length + 1) : ctx.t.saving(pending.file.name) });
    await save(pending, 'new', { chat_id: message.chat.id, message_id: sent.message_id }, ctx, { title, fresh: true });
  })().catch((err) => logger.error(`[Telegram] name: ${err.message}`));
  return null;
}

/** «Печатает…» в шапке чата, пока идёт долгая работа. Telegram гасит его через 5 секунд — повторяем, пока не остановят. */
function typing(ctx, chatId, action = 'typing') {
  const tick = () => ctx.call('sendChatAction', { chat_id: chatId, action }).catch(() => {});
  tick();
  const timer = setInterval(tick, 4500);
  timer.unref?.();
  return () => clearInterval(timer);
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
  const opensDoc = ctx.opens(doc.clientCaseId ? t.openCase : t.open, doc.clientCaseId ? `/tg?to=/cases/${doc.clientCaseId}` : '/tg?to=/documents');
  // После разбора — следующий шаг: справка для того, кому она нужна, или документ на сайте
  const next = [[{ text: t.note, callback_data: `n:${doc.id}` }], [opensDoc]];
  const send = (text) => ctx.call('sendMessage', { chat_id: chat, text, reply_markup: { inline_keyboard: next } });
  const report = (r) => t.result(doc.name, r) + (r.risks?.length ? `\n\n${bullet(r.risks)}${r.risks.length > 3 ? `\n${t.more(r.risks.length - 3)}` : ''}` : '');
  if (doc.aiAnalysis?.score !== undefined) { send(report(doc.aiAnalysis)).catch(() => {}); return done(); }

  // Два нажатия подряд — один разбор и один списанный вопрос
  const redis = getRedis();
  if (!redis) return done(t.noFiles, true);
  if (!await redis.set(`tg:an:${doc.id}`, '1', { NX: true, EX: 900 })) return done(t.analyzing);
  const slot = await require('../middleware/aiLimit').reserveAi(user.id);
  if (!slot.ok) { redis.del(`tg:an:${doc.id}`).catch(() => {}); return done(t.limit, true); }
  (async () => {
    // Ожидание видно в сообщении и в шапке чата, а не во всплывашке на две секунды
    const status = await ctx.call('sendMessage', { chat_id: chat, text: t.analyzingFor(doc.name) }).catch(() => null);
    const stop = typing(ctx, chat);
    let result;
    try {
      result = await require('./legalAi').analyzeDocument({ path: doc.path, name: doc.name });
      await doc.reload();
      await doc.update({ aiAnalysis: { ...result, notes: doc.aiAnalysis?.notes }, status: result.score >= 80 ? 'verified' : result.score >= 50 ? 'issues' : 'rejected' });
    } catch (err) {
      slot.refund(); // как на сайте: неудачный разбор вопрос не тратит
      logger.error(`[Telegram] analyze: ${err.message}`);
      result = null;
    } finally { stop(); redis.del(`tg:an:${doc.id}`).catch(() => {}); }
    const text = result ? report(result) : t.failed;
    if (status?.message_id) await ctx.call('editMessageText', { chat_id: chat, message_id: status.message_id, text, reply_markup: { inline_keyboard: result ? next : [[opensDoc]] } });
    else await send(text);
  })().catch(() => {});
  return done();
}

const PURPOSES = ['self', 'lawyer', 'reply', 'sign', 'court'];
const cut = (text, n = 4000) => (text.length > n ? `${text.slice(0, n - 1)}…` : text); // в сообщение Telegram входит 4096 знаков

/** Справка текстом для Telegram: заголовок, суть, затем разделы, где есть что сказать. */
const h = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); // для parse_mode HTML
const noteText = (name, note, t, inCase) => cut([
  `<b>${h(t.noteTitle(name))}</b>\n${h(t.purposes[note.purpose])}${note.documentType ? ` · ${h(note.documentType)}` : ''}`,
  note.summary && h(note.summary),
  ...[['points', '•'], ['dates', '•'], ['todo', 'n'], ['questions', '•']]
    .filter(([k]) => note[k]?.length)
    .map(([k, mark]) => `<b>${h(t.noteParts[k])}</b>\n${note[k].slice(0, 5).map((x, i) => `${mark === 'n' ? `${i + 1}.` : mark} ${h(short(String(x), 300))}`).join('\n')}`),
  inCase ? t.noteSaved : t.noteLoose, // без дела справку на сайте не видно: так и говорим
].filter(Boolean).join('\n\n'), 3900); // запас под теги: длину Telegram считает без них, но обрезка не должна резать тег

// ── Срок из справки ──

const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const pad = (n) => String(n).padStart(2, '0');
const REMIND_BEFORE = [4320, 1440]; // за три дня и за день, как у срока юриста и калькулятора

/** Даты из «Сроков и сумм», где день, месяц и год названы явно и день ещё впереди. Дату читает код, не модель. */
function datesOf(note, now = new Date()) {
  return (note?.dates || []).map((line, i) => {
    const text = String(line);
    const m = /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/.exec(text) || new RegExp(`(\\d{1,2})\\s+(${MONTHS.join('|')})\\s+(\\d{4})`, 'i').exec(text);
    if (!m) return null;
    const [day, month, year] = [Number(m[1]), /^\d+$/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[3])];
    if (new Date(Date.UTC(year, month - 1, day)).getUTCDate() !== day || month < 1 || month > 12) return null; // 31.02 — не дата
    const dueAt = new Date(`${year}-${pad(month)}-${pad(day)}T18:00:00+05:00`); // «до такого-то числа» — до вечера по Ташкенту
    return dueAt > now ? { i, text: short(text, 200), dueAt, label: `${pad(day)}.${pad(month)}.${year}` } : null;
  }).filter(Boolean);
}

/** Документ клиента в открытом деле и справка к нему. */
async function noteOf(query, id, purpose) {
  const user = await User.findOne({ where: { telegramId: String(query.from.id) } });
  const doc = user && await Document.findOne({ where: { id, userId: user.id, archivedAt: null } });
  const clientCase = doc?.clientCaseId && await ClientCase.findOne({ where: { id: doc.clientCaseId, clientId: user.id, archivedAt: null, status: { [Op.notIn]: ['archived', 'closed'] } } });
  const note = doc?.aiAnalysis?.notes?.find((n) => n.purpose === purpose);
  return clientCase && note ? { user, doc, clientCase, note } : null;
}

/** «Поставить срок»: какие даты из справки, отдельным сообщением — справка остаётся на виду. */
async function askDeadline(query, data, ctx) {
  const [, id, purpose] = data.split(':');
  const found = await noteOf(query, id, purpose);
  const dates = found ? datesOf(found.note) : [];
  if (!dates.length) return { method: 'answerCallbackQuery', callback_query_id: query.id, text: found ? ctx.t.noDates : ctx.t.placeGone, show_alert: true };
  ctx.call('sendMessage', {
    chat_id: query.message.chat.id, text: ctx.t.whichDate(found.clientCase.title),
    reply_markup: { inline_keyboard: dates.map((d) => [{ text: short(d.text.includes(d.label) ? d.text : `${d.label} · ${d.text}`, 60), callback_data: `ds:${id}:${purpose}:${d.i}` }]) },
  }).catch((err) => logger.error(`[Telegram] deadline: ${err.message}`));
  return { method: 'answerCallbackQuery', callback_query_id: query.id };
}

/** Выбрана дата: срок ложится в дело с напоминаниями; их получает и юрист, которому открыто дело. Повтор второй срок не ставит. */
async function setDeadline(query, data, ctx) {
  const { t } = ctx;
  const [, id, purpose, i] = data.split(':');
  const found = await noteOf(query, id, purpose);
  const date = found && datesOf(found.note).find((d) => d.i === Number(i));
  if (!date) return { method: 'answerCallbackQuery', callback_query_id: query.id, text: found ? t.noDates : t.placeGone, show_alert: true };
  const { user, doc, clientCase } = found;
  const made = await sequelize.transaction(async (transaction) => {
    if (await CaseDeadline.findOne({ where: { clientCaseId: clientCase.id, title: date.text, dueAt: date.dueAt, status: 'pending' }, transaction, lock: transaction.LOCK.UPDATE })) return false;
    const deadline = await CaseDeadline.create({ clientCaseId: clientCase.id, title: date.text, dueAt: date.dueAt, timezone: 'Asia/Tashkent', source: 'document', priority: 'medium' }, { transaction });
    for (const intervalMinutes of REMIND_BEFORE) {
      const remindAt = new Date(date.dueAt.getTime() - intervalMinutes * 60000);
      if (remindAt > new Date()) {
        await DeadlineReminder.create({ deadlineId: deadline.id, channel: 'in_app', intervalMinutes, remindAt, nextAttemptAt: remindAt, idempotencyKey: `${deadline.id}:in_app:${remindAt.toISOString()}` }, { transaction });
      }
    }
    await CaseAuditEvent.create({ clientCaseId: clientCase.id, actorUserId: user.id, eventType: 'deadline_created', metadata: { deadlineId: deadline.id, source: 'document', documentId: doc.id } }, { transaction });
    return true;
  });
  if (made) require('./notificationService').caseDeadlineAdded(clientCase.id, user.name, date.text, date.dueAt);
  await ctx.call('editMessageText', {
    chat_id: query.message.chat.id, message_id: query.message.message_id, text: (made ? t.deadlineSet : t.deadlineThere)(date.text, date.label, clientCase.title),
    reply_markup: { inline_keyboard: [[ctx.opens(t.openCase, `/tg?to=/cases/${clientCase.id}`)]] },
  }).catch((err) => logger.error(`[Telegram] deadline: ${err.message}`));
  return { method: 'answerCallbackQuery', callback_query_id: query.id };
}

/** «Сделать справку»: сначала спросить, для чего она. */
async function askPurpose(query, data, ctx) {
  const user = await User.findOne({ where: { telegramId: String(query.from.id) } });
  const doc = user && await Document.findOne({ where: { id: data.slice(2), userId: user.id }, attributes: ['id', 'name'] });
  if (!doc) return { method: 'answerCallbackQuery', callback_query_id: query.id, text: ctx.t.placeGone, show_alert: true };
  ctx.call('sendMessage', {
    chat_id: query.message.chat.id, text: ctx.t.notePurpose(doc.name),
    reply_markup: { inline_keyboard: PURPOSES.map((p) => [{ text: ctx.t.purposes[p], callback_data: `p:${doc.id}:${p}` }]) },
  }).catch((err) => logger.error(`[Telegram] note: ${err.message}`));
  return { method: 'answerCallbackQuery', callback_query_id: query.id };
}

/** Выбрана цель справки: elex читает документ, справка ложится рядом с ним (её видит и юрист, которому открыто дело). */
async function makeNote(query, data, ctx) {
  const { t } = ctx;
  const [, id, purpose] = data.split(':');
  const done = (text, alert = false) => ({ method: 'answerCallbackQuery', callback_query_id: query.id, text, show_alert: alert });
  const user = await User.findOne({ where: { telegramId: String(query.from.id) } });
  const doc = user && PURPOSES.includes(purpose) && await Document.findOne({ where: { id, userId: user.id, archivedAt: null } });
  if (!doc) return done(t.placeGone, true);
  // Вопрос «для чего» становится справкой: сначала видно, что она готовится, потом она сама — одно сообщение, без минуты тишины
  const where = { chat_id: query.message.chat.id, message_id: query.message.message_id };
  const opensNote = doc.clientCaseId
    ? ctx.opens(t.openNote, `/tg?to=${encodeURIComponent(`/cases/${doc.clientCaseId}#documents`)}`) : ctx.opens(t.open, '/tg?to=/documents');
  const show = (text, buttons = [opensNote]) => ctx.call('editMessageText', { ...where, text, parse_mode: 'HTML', reply_markup: { inline_keyboard: buttons.map((b) => [b]) } });
  // В справке есть будущая дата, а документ в деле — её можно сразу поставить сроком
  const showNote = (note) => show(noteText(doc.name, note, t, Boolean(doc.clientCaseId)), [
    ...(doc.clientCaseId && datesOf(note).length ? [{ text: t.setDeadline, callback_data: `d:${doc.id}:${purpose}` }] : []), opensNote,
  ]);
  const ready = doc.aiAnalysis?.notes?.find((n) => n.purpose === purpose);
  if (ready) { showNote(ready).catch(() => {}); return done(); }

  const redis = getRedis();
  if (!redis) return done(t.noFiles, true);
  const lock = `tg:note:${doc.id}:${purpose}`;
  if (!await redis.set(lock, '1', { NX: true, EX: 900 })) return done(t.noting);
  const slot = await require('../middleware/aiLimit').reserveAi(user.id);
  if (!slot.ok) { redis.del(lock).catch(() => {}); return done(t.limit, true); }
  show(h(t.notingFor(t.purposes[purpose], doc.name)), []).catch(() => {});
  const stop = typing(ctx, where.chat_id);
  (async () => {
    let note = null;
    try {
      note = { purpose, ...await require('./legalAi').documentNote({ path: doc.path, name: doc.name }, purpose), at: new Date().toISOString() };
      await doc.reload(); // пока elex читал, документ могли разобрать: разбор не затираем
      const notes = [...(doc.aiAnalysis?.notes || []).filter((n) => n.purpose !== purpose), note];
      await doc.update({ aiAnalysis: { ...doc.aiAnalysis, notes } });
      if (doc.clientCaseId) tellCase(doc, user, purpose).catch((err) => logger.error(`[Telegram] note event: ${err.message}`)); // справка уже сохранена: сбой события её не отменяет
    } catch (err) {
      slot.refund(); // неудачная справка вопрос не тратит
      logger.error(`[Telegram] note: ${err.message}`);
      note = null;
    } finally { stop(); redis.del(lock).catch(() => {}); }
    await (note ? showNote(note) : show(h(t.failed)));
  })().catch(() => {});
  return done();
}

/** Справка — событие дела; юрист, которому клиент открыл материалы, узнаёт о ней. */
async function tellCase(doc, user, purpose) {
  await CaseAuditEvent.create({ clientCaseId: doc.clientCaseId, actorUserId: user.id, eventType: 'document_note', metadata: { documentId: doc.id, purpose, source: 'telegram' } });
  await require('./notificationService').tellCaseLawyers(doc.clientCaseId, 'case_document', 'Клиент сделал справку по документу', `${user.name}: ${doc.name}`);
}

// ── /cases: мои дела ──

const day = (d) => new Date(d).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' });
const OPEN_CASE = { archivedAt: null, status: { [Op.notIn]: ['archived', 'closed'] } };

/** Открытые дела человека, ближайший срок — первым. Список по просьбе самого человека; в уведомления подробности не идут. */
async function myCases(message, { t, opens }) {
  const user = await User.findOne({ where: { telegramId: String(message.from.id) } });
  if (!user || user.role === 'admin') return { text: t.needLink, buttons: [opens(t.toSettings, '/tg?open=settings')] };
  const soon = { model: CaseDeadline, as: 'deadlines', where: { status: 'pending', dueAt: { [Op.gt]: new Date() } }, required: false };
  const next = (deadlines = []) => deadlines.reduce((a, d) => (!a || d.dueAt < a.dueAt ? d : a), null);
  let rows;
  if (user.role === 'lawyer') {
    // Сроки юристу видны только по делам, материалы которых клиент открыл
    const matters = await Matter.findAll({ where: { lawyerId: user.id, status: 'active' }, order: [['updatedAt', 'DESC']], limit: 20, include: [{ model: User, as: 'client', attributes: ['name'] }] });
    const shared = matters.filter((m) => m.caseSharedAt && m.clientCaseId).map((m) => m.clientCaseId);
    const deadlines = shared.length ? await CaseDeadline.findAll({ where: { clientCaseId: shared, status: 'pending', dueAt: { [Op.gt]: new Date() } } }) : [];
    rows = matters.map((m) => ({ title: `${m.title}${m.client?.name ? ` · ${m.client.name}` : ''}`, next: m.caseSharedAt ? next(deadlines.filter((d) => d.clientCaseId === m.clientCaseId)) : null }));
  } else {
    const cases = await ClientCase.findAll({ where: { clientId: user.id, ...OPEN_CASE }, order: [['updatedAt', 'DESC']], limit: 20, include: [soon] });
    rows = cases.map((c) => ({ id: c.id, title: c.title, next: next(c.deadlines) }));
  }
  if (!rows.length) return { text: user.role === 'lawyer' ? t.noMatters : t.noCases, buttons: [opens(user.role === 'lawyer' ? t.cabinet : t.open, '/tg')] };
  rows.sort((a, b) => (a.next?.dueAt || Infinity) - (b.next?.dueAt || Infinity));
  const shown = rows.slice(0, 6);
  // Срок из справки уже начинается с даты («до 01.02.2027 внести залог») — второй раз её не пишем
  const text = [t.casesTitle, ...shown.map((r, i) => `${i + 1}. ${short(r.title, 80)}\n   ${!r.next ? t.noDeadline : r.next.title.includes(day(r.next.dueAt)) ? short(r.next.title, 90) : `${t.until(day(r.next.dueAt))}: ${short(r.next.title, 80)}`}`)]
    .concat(rows.length > shown.length ? [t.more(rows.length - shown.length)] : []).join('\n\n');
  const buttons = user.role === 'lawyer'
    ? [opens(t.cabinet, '/tg?to=/lawyer/matters'), opens(t.deadlinesBtn, '/tg?to=/lawyer/deadlines')]
    : shown.map((r) => opens(short(r.title, 40), `/tg?to=/cases/${r.id}`));
  return { text, buttons };
}

/** Нажатая кнопка под сообщением бота. */
function onButton(query, ctx) {
  const data = String(query.data || '');
  if (data.startsWith('n:')) return askPurpose(query, data, ctx);
  if (data.startsWith('p:')) return makeNote(query, data, ctx);
  if (data.startsWith('f:')) return choose(query, data, ctx);
  if (data.startsWith('t:')) return chooseName(query, data, ctx);
  if (data.startsWith('a:')) return analyze(query, data, ctx);
  if (data.startsWith('d:')) return askDeadline(query, data, ctx);
  if (data.startsWith('ds:')) return setDeadline(query, data, ctx);
  return { method: 'answerCallbackQuery', callback_query_id: query.id };
}

module.exports = { offer, onButton, named, myCases, fileOf, noteText, datesOf };
