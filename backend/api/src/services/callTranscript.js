const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const { CallTranscript, Consultation, Matter, TimeEntry, User } = require('../models');
const logger = require('../config/logger');
const { emitToUser } = require('../socket/io');
const { createNotification } = require('./notificationService');
const speech = require('./speech');

/**
 * Запись разговора и расшифровка. Каждый браузер пишет только свой микрофон, поэтому кто говорит — известно точно.
 * Пишем, только когда согласились оба. Звук живёт до готового текста, потом удаляется.
 */
const fail = (status, message) => Object.assign(new Error(message), { status });
const FLUSH_MS = () => Number(process.env.TRANSCRIPT_FLUSH_MS) || 15000; // после «стоп» браузеры досылают последние секунды
const SILENT_MS = 3 * 60 * 1000; // столько нет звука ни от кого — обе вкладки закрыли
const MAX_PIECES = 2500;
const running = new Set(); // shortcut: расшифровка идёт в процессе сервера; при нескольких серверах нужна общая очередь

const dirOf = (id) => path.join(process.env.UPLOAD_DIR || './uploads', 'calls', id);
const visit = async (user, consultationId) => {
  const consultation = await Consultation.findByPk(consultationId);
  if (!consultation || ![consultation.clientId, consultation.lawyerId].includes(user.id)) throw fail(404, 'Консультация не найдена');
  return consultation;
};
const rowOf = (consultationId) => CallTranscript.findOne({ where: { consultationId } });

const view = (row) => (row && {
  status: row.status, askedBy: row.askedBy, startedAt: row.startedAt, stoppedAt: row.stoppedAt, error: row.error,
  segments: row.status === 'ready' ? row.segments : [],
});
const tell = (consultation, row) => {
  const { segments, ...state } = view(row) || { status: null };
  for (const id of [consultation.clientId, consultation.lawyerId]) emitToUser(id, 'transcript', { consultationId: consultation.id, ...state });
};

/** Звук одного включения: имя папки «роль-миллисекунды от начала записи», внутри куски по порядку. */
const takesOf = (id) => {
  const dir = dirOf(id);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((name) => {
    const [role, at] = name.split('-');
    const files = fs.readdirSync(path.join(dir, name)).sort().map((f) => path.join(dir, name, f));
    return { name, role, at: Number(at), files };
  }).filter((t) => t.files.length);
};
const lastSound = (row) => Math.max(+row.startedAt, ...takesOf(row.id).map((t) => fs.statSync(t.files[t.files.length - 1]).mtimeMs));

/** Реплики двух дорожек в один разговор: по времени, подряд идущие слова одного человека — одним абзацем. */
const weave = (parts) => parts.flatMap(({ role, at, segments }) => segments.map((s) => ({ role, at: at / 1000 + s.start, end: at / 1000 + s.end, text: String(s.text || '').trim() })))
  .filter((s) => s.text).sort((a, b) => a.at - b.at)
  .reduce((all, s) => {
    const last = all[all.length - 1];
    if (last && last.role === s.role && s.at - last.end < 20 && last.text.length < 600) { last.text += ` ${s.text}`; last.end = s.end; } else all.push({ ...s });
    return all;
  }, []).map(({ role, at, text }) => ({ role, at: Math.round(at), text }));

const decode = async (row) => {
  if (running.has(row.id)) return;
  running.add(row.id);
  const consultation = await Consultation.findByPk(row.consultationId);
  try {
    const parts = [];
    for (const take of takesOf(row.id)) parts.push({ ...take, segments: await speech.transcribe(Buffer.concat(take.files.map((f) => fs.readFileSync(f))), row.language) });
    const segments = weave(parts);
    // Пока шла расшифровка, запись могли удалить — тогда текст не сохраняем
    const [saved] = await CallTranscript.update(segments.length ? { status: 'ready', segments, error: null } : { status: 'failed', error: 'В записи не слышно речи' }, { where: { id: row.id, status: 'processing' } });
    fs.rmSync(dirOf(row.id), { recursive: true, force: true });
    if (saved && segments.length) {
      for (const id of [consultation.clientId, consultation.lawyerId]) await createNotification(id, 'call_transcript', 'Расшифровка разговора готова', 'Её видите только вы и собеседник.', { consultationId: consultation.id });
    }
  } catch (err) {
    logger.error('Call transcript failed', { id: row.id, message: err.message });
    await CallTranscript.update({ status: 'failed', error: 'Расшифровать не получилось. Запись сохранена, попробуйте ещё раз.' }, { where: { id: row.id, status: 'processing' } });
  } finally {
    running.delete(row.id);
    tell(consultation, await rowOf(row.consultationId));
  }
};
const processSoon = (row, ms) => setTimeout(() => decode(row).catch((err) => logger.error('Call transcript crashed', { message: err.message })), ms).unref();

/** Обе вкладки закрыли без «стоп» или сервер перезапускался — доводим дело до конца, когда кто-то заглянул. */
const get = async (user, consultationId) => {
  const consultation = await visit(user, consultationId);
  let row = await rowOf(consultationId);
  if (row?.status === 'recording' && Date.now() - lastSound(row) > SILENT_MS) row = await finish(consultation, row);
  else if (row?.status === 'processing' && Date.now() - row.stoppedAt > FLUSH_MS() + 5000) processSoon(row, 0);
  const other = await User.findByPk(user.id === consultation.clientId ? consultation.lawyerId : consultation.clientId, { attributes: ['name'] });
  return { available: speech.configured(), other: other?.name || '', myRole: user.id === consultation.clientId ? 'client' : 'lawyer', ...(view(row) || { status: null }), billTo: await billTo(user, consultation, row) };
};

/** Бесплатный разговор по делу юрист может занести в часы; за оплаченную встречу второй раз не берём. */
const billTo = async (user, c, row) => {
  if (user.id !== c.lawyerId || row?.status !== 'ready' || !(c.isFree || !c.price)) return null;
  const matter = await Matter.findOne({ where: { lawyerId: c.lawyerId, clientId: c.clientId, status: 'active', ...(c.clientCaseId ? { clientCaseId: c.clientCaseId } : {}) }, order: [['createdAt', 'DESC']] });
  // звонок уже записан сам (время разговора) — второй раз в часы не заносим
  if (!matter || await TimeEntry.findOne({ where: { [Op.or]: [{ matterId: matter.id, startedAt: row.startedAt }, { consultationId: c.id }] } })) return null;
  return { id: matter.id, title: matter.title };
};

const ask = async (user, consultationId, language) => {
  if (!speech.configured()) throw fail(503, 'Расшифровка разговоров пока не подключена');
  const consultation = await visit(user, consultationId);
  if (!consultation.callStartedAt || consultation.status !== 'in_progress') throw fail(409, 'Записать можно только идущий разговор');
  const fresh = { status: 'asked', askedBy: user.id, language: language === 'uz' ? 'uz' : 'ru' };
  const row = await rowOf(consultationId);
  if (row && !['asked', 'declined'].includes(row.status)) throw fail(409, 'Этот разговор уже записан или пишется');
  if (row) await row.update(fresh);
  else await CallTranscript.create({ consultationId, ...fresh });
  const saved = await rowOf(consultationId);
  tell(consultation, saved);
  return view(saved);
};

const answer = async (user, consultationId, yes) => {
  const consultation = await visit(user, consultationId);
  // Согласие даёт только второй участник: условие стоит в самом UPDATE
  const [done] = await CallTranscript.update(yes ? { status: 'recording', startedAt: new Date() } : { status: 'declined' }, { where: { consultationId, status: 'asked', askedBy: { [Op.ne]: user.id } } });
  if (!done) throw fail(409, 'Просьба о записи уже не действует');
  const row = await rowOf(consultationId);
  tell(consultation, row);
  return view(row);
};

const finish = async (consultation, row) => {
  const [done] = await CallTranscript.update({ status: 'processing', stoppedAt: new Date() }, { where: { id: row.id, status: 'recording' } });
  const next = await row.reload();
  if (done) { tell(consultation, next); processSoon(next, FLUSH_MS()); }
  return next;
};
const stop = async (user, consultationId) => {
  const consultation = await visit(user, consultationId);
  const row = await rowOf(consultationId);
  return view(row && await finish(consultation, row));
};

const piece = async (user, consultationId, { take, seq, body }) => {
  const consultation = await visit(user, consultationId);
  const row = await rowOf(consultationId);
  const open = row && (row.status === 'recording' || (row.status === 'processing' && Date.now() - row.stoppedAt < FLUSH_MS()));
  if (!open) throw fail(409, 'Запись остановлена');
  const n = Number(seq);
  if (!Buffer.isBuffer(body) || !body.length || !Number.isInteger(n) || n < 0 || n >= MAX_PIECES) throw fail(400, 'Неверный кусок записи');
  const role = user.id === consultation.clientId ? 'client' : 'lawyer';
  if (take && !new RegExp(`^${role}-\\d{1,9}$`).test(take)) throw fail(400, 'Неверная запись');
  if (!take && takesOf(row.id).length >= 60) throw fail(429, 'Слишком много включений записи');
  // Первый кусок приходит через пять секунд после включения микрофона: время считает сервер, часы телефонов врут
  const name = take || `${role}-${Math.max(0, Date.now() - row.startedAt - 5000)}`;
  const dir = path.join(dirOf(row.id), name);
  if (take && !fs.existsSync(dir)) throw fail(404, 'Запись не найдена');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, String(n).padStart(5, '0')), body);
  return { take: name };
};

const retry = async (user, consultationId) => {
  const consultation = await visit(user, consultationId);
  const row = await rowOf(consultationId);
  if (row?.status !== 'failed' || !takesOf(row.id).length) throw fail(409, 'Записи уже нет');
  await row.update({ status: 'processing', stoppedAt: new Date(Date.now() - FLUSH_MS()), error: null });
  tell(consultation, row);
  processSoon(row, 0);
  return view(row);
};

const remove = async (user, consultationId) => {
  const consultation = await visit(user, consultationId);
  const row = await rowOf(consultationId);
  if (row) { await row.destroy(); fs.rmSync(dirOf(row.id), { recursive: true, force: true }); tell(consultation, null); }
  return { status: null };
};

module.exports = { answer, ask, get, piece, remove, retry, stop, weave };
