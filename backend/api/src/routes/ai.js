const router = require('express').Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../middleware/auth');
const { AIConversation, AIFact, AIMessage, ClientCase, User } = require('../models');
const crypto = require('crypto');
const { checkChatLimit, aiDay, pgCounter } = require('../middleware/aiLimit');
const { getRedis } = require('../config/redis');
const legalAi = require('../services/legalAi');
const aiEngine = require('../services/aiEngine');
const logger = require('../config/logger');
const { carrySources, withCarried } = require('../services/carrySources');
const lawBase = require('../services/lawBase');
const lawCards = require('../services/lawCards');
const { dropService } = require('../services/aiEngine/liveLang');
const { sayBody } = require('../i18n/serverText');
const { cleanTrace } = require('../services/innerWords');
const chatLang = require('../services/chatLang');
const chatMemory = require('../services/chatMemory');
const userMemory = require('../services/userMemory');
const { caseBlocks } = require('../services/caseAnalysisService');
const { decodeUploadFilename } = require('../utils/uploadFilename');
const { AI_ATTACHMENT_EXTENSIONS, fileFilterFor, validateUploadSignatures } = require('../services/uploadSecurity');

// File upload for AI chat. В проде UPLOAD_DIR указывает на записываемый volume
// (напр. /data/uploads); в dev — относительная папка внутри проекта.
const aiUploadDir = process.env.UPLOAD_DIR
  ? path.join(process.env.UPLOAD_DIR, 'ai-chat')
  : path.join(__dirname, '../../uploads/ai-chat');
const upload = multer({
  dest: aiUploadDir,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB
  fileFilter: fileFilterFor(AI_ATTACHMENT_EXTENSIONS),
});

// Прошлые реплики для модели: сжатая память парой и последние после неё (services/chatMemory.js)
const messagesOf = (conversationId) => AIMessage.findAll({ where: { conversationId }, order: [['createdAt', 'ASC']], attributes: ['text', 'isUser', 'createdAt'] });
const historyOf = async (conversation, about) => chatMemory.historyFor(conversation, await messagesOf(conversation.id), about);

// Тексты файлов беседы: следующий вопрос («а что в пункте 4?») — про тот же файл, а сам файл после ответа удаляется.
// shortcut: в памяти процесса на 2 часа, на диск и в базу не пишем; станет несколько копий сервера — перенести в Redis
const HOLD_MS = 2 * 60 * 60 * 1000;
const held = new Map();
const hold = (id, blocks) => {
  held.delete(id);
  held.set(id, { at: Date.now(), blocks: blocks.slice(-5) });
  for (const [key, x] of held) if (held.size > 200 || Date.now() - x.at > HOLD_MS) held.delete(key);
};
const heldFor = (id) => { const x = held.get(id); return x && Date.now() - x.at < HOLD_MS ? x.blocks : []; };
// Файл без слов — тоже вопрос: человек хочет понять, что ему прислали
const ABOUT_FILE = { ru: 'Что это за документ и что в нём для меня важно?', uz: 'Бу қандай ҳужжат ва унда мен учун нима муҳим?', uzl: 'Bu qanday hujjat va unda men uchun nima muhim?', en: 'What is this document and what in it matters to me?' };

// ─── POST /api/ai/chat/message — send message (with optional files) ───
router.post('/chat/message', authenticate, checkChatLimit, upload.array('files', 5), validateUploadSignatures(AI_ATTACHMENT_EXTENSIONS), async (req, res, next) => {
  const uploaded = req.files || [];
  const cleanupFiles = () => {
    for (const att of uploaded) {
      try { fs.unlinkSync(att.path); } catch (e) { /* ignore */ }
    }
  };
  // Поток этапов (Accept: application/x-ndjson): строка на этап, последней — итог со своим статусом.
  // HTTP к этому моменту уже 200, поэтому слот лимита при неуспехе возвращаем сами.
  const live = /application\/x-ndjson/.test(req.headers.accept || '');
  const line = (data) => res.write(`${JSON.stringify(data)}\n`);
  if (live) res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
  const send = (status, body) => {
    if (!live) return res.status(status).json(body);
    if (status >= 400 && req.refundAI) req.refundAI();
    line({ done: true, status, body: sayBody(body, req.uiLang, status) });
    return res.end();
  };
  // Человек нажал «Стоп» или закрыл страницу до ответа: слот лимита возвращаем, обмен в беседу не пишем
  let gone = false;
  const stop = new AbortController(); // и ИИ дальше не работает: ответ уже некому читать
  res.on('close', () => { if (!res.writableEnded) { gone = true; stop.abort(); if (req.refundAI) req.refundAI(); } });
  try {
    const { conversationId, matterId } = req.body;
    const said = String(req.body.message || '');
    const message = said.trim() || !uploaded.length ? said : ABOUT_FILE[req.body.ui] || ABOUT_FILE.ru;
    if (!message.trim()) {
      // файлы почистит finally
      return send(400, { error: 'Сообщение не может быть пустым' });
    }

    // Лимит кончился: дальше идёт только короткое сообщение без файлов, и elex ответит на него лишь без модели (quickOnly ниже)
    if (req.aiOver && (uploaded.length || message.length > 200 || !require('../services/aiEngine/elex').quickReady())) return send(429, req.aiOver);

    // Find or create conversation
    let conversation;
    if (conversationId) {
      conversation = await AIConversation.findByPk(conversationId);
      // БЕЗОПАСНОСТЬ: нельзя писать в чужой диалог (IDOR)
      if (conversation && conversation.userId !== req.userId) {
        return send(403, { error: 'Нет доступа к этому диалогу' });
      }
    }

    let brief = null;
    if (matterId && req.userRole === 'lawyer') {
      try { brief = await require('../services/matterService').aiBrief({ id: req.userId }, String(matterId)); } catch (e) { if (e.status === 404) return send(404, { error: e.message }); throw e; }
    }
    const attachments = uploaded.map((f) => ({ path: f.path, name: decodeUploadFilename(f.originalname) }));
    // Язык хода: всё в этом ответе идёт на языке последнего сообщения человека; нажатый вариант и слабое сообщение («ok», имя) язык не меняют
    const prevAnswer = conversation && await AIMessage.findOne({ where: { conversationId: conversation.id, isUser: false }, order: [['createdAt', 'DESC']] });
    // прошлый ход без ответа (elex не ответил) — его язык берём из слов человека, а не из языка интерфейса
    const prevSaid = !prevAnswer?.blocks?.lang && conversation && await AIMessage.findOne({ where: { conversationId: conversation.id, isUser: true }, order: [['createdAt', 'DESC']] });
    // Память о человеке — только с его согласия; язык оттуда решает лишь первое слабое сообщение («ok»)
    const knows = await userMemory.active(req.userId, req.userRole);
    const facts = knows ? await userMemory.list(req.userId) : [];
    const knownLang = facts.find((f) => f.kind === 'lang')?.text;
    const prev = prevAnswer?.blocks?.lang || (prevSaid && chatLang.speechLang(prevSaid.text)) || knownLang;
    const lang = chatLang.turnLang({ text: message, prev, ui: req.body.ui, picked: String(req.body.picked) === 'true' });
    const about = userMemory.asTurns(facts, lang);
    // запоминаем параллельно с ответом: человек лишнего не ждёт
    const noticed = knows && said.trim() && !req.aiOver ? userMemory.extract(said, facts, lang) : null;
    const legalCase = conversation && await ClientCase.findOne({ where: { conversationId: conversation.id, clientId: req.userId } });
    const before = conversation ? heldFor(conversation.id) : [];
    // Ход работы хранится вместе с ответом: когда начался каждый этап (мс от начала) и сколько статей найдено
    const run = { t0: Date.now(), log: [{ stage: 'read', t: 0 }] };
    if (live) line({ stage: 'read', lang }); // первый байт сразу; язык хода — чтобы ход работы шёл на языке человека: шлюз не рвёт долгий ответ
    const aiResponse = await aiEngine.ask({
      signal: stop.signal,
      role: req.userRole,
      onStage: (stage, data) => {
        // note — что именно делает ИИ своими словами; первая такая строка заменяет безымянное «Читаю вопрос»
        const last = run.log[run.log.length - 1];
        if (data?.note && last.stage === stage && !last.note) last.note = data.note;
        else if (last.stage !== stage || (data?.note && last.note !== data.note)) run.log.push({ stage, t: Date.now() - run.t0, ...(data?.note && { note: data.note }) });
        if (data?.found != null) run.found = data.found;
        if (live) line({ stage, ...data });
      },
      question: message,
      quickOnly: Boolean(req.aiOver),
      lang,
      // Юрист выбрал дело: сводка дела первой парой беседы; в базу идёт только сам вопрос
      history: [...(brief ? [{ role: 'user', content: brief.text }, { role: 'assistant', content: 'Понял, отвечаю по этому делу.' }] : []), ...(conversation ? await historyOf(conversation, about) : about)],
      files: attachments,
      caseBlocks: [...(legalCase ? await caseBlocks(legalCase) : []), ...before],
    });

    // В базу пишем только состоявшийся обмен: при сбое ИИ не остаётся вопроса без ответа.
    if (gone) return undefined;
    if (conversation && !aiResponse.sources?.length) {
      const past = await AIMessage.findAll({ where: { conversationId: conversation.id, isUser: false }, order: [['createdAt', 'DESC']], limit: 20 });
      // статьи из прошлых ответов: шапка — на языке этого хода
      aiResponse.sources = await lawCards.dress(carrySources(aiResponse.reply, [], past.flatMap((m) => m.sources || [])), lang);
    }
    if (!conversation) {
      conversation = await AIConversation.create({
        userId: req.userId,
        title: message.substring(0, 50) + (message.length > 50 ? '...' : ''),
      });
    }
    await AIMessage.create({
      conversationId: conversation.id,
      text: attachments.length ? `${message}\n📎 Прикреплено: ${attachments.map((f) => f.name).join(', ')}` : message,
      isUser: true,
    });
    await AIMessage.create({
      conversationId: conversation.id,
      text: aiResponse.reply,
      isUser: false,
      category: aiResponse.category,
      sources: aiResponse.sources,
      blocks: { ...aiResponse.blocks, lang, trace: { t0: 0, end: Date.now() - run.t0, log: run.log, ...(run.found != null ? { found: run.found } : {}) } },
    });

    if (aiResponse.read && !legalCase) hold(conversation.id, [...before, ...aiResponse.read]); // файлы дела и так читаются из досье

    // Беседа по делу: приложенные файлы остаются в досье, чтобы их видели ИИ в следующих ответах и юрист
    let savedFiles = 0;
    if (legalCase) {
      const { storeDocx } = require('../services/docxTemplate');
      for (const file of attachments) {
        const ext = path.extname(file.name).slice(1).toLowerCase();
        try {
          const document = await storeDocx(req.userId, path.basename(file.name, path.extname(file.name)), await fs.promises.readFile(file.path), 'Другое', ext);
          await document.update({ clientCaseId: legalCase.id });
          savedFiles += 1;
        } catch (e) {
          logger.warn('Chat file not saved to case', { message: e.message }); // ответ важнее: человек получит его и без сохранения
        }
      }
    }

    // Update conversation category
    if (aiResponse.category && !conversation.category) {
      conversation.category = aiResponse.category;
      await conversation.save();
    }

    // Не успело к ответу — не запоминаем: молча, без строки «Запомнил», ничего не сохраняется
    let remembered = [];
    if (noticed) {
      let timer;
      const found = await Promise.race([noticed, new Promise((resolve) => { timer = setTimeout(resolve, 2500, []); })]);
      clearTimeout(timer);
      const spoken = chatLang.speechLang(said);
      // язык пишем один раз и меняем только с новой беседой: человек, что переключается на ходу, строк «Запомнил» не получает
      if (spoken && spoken !== knownLang && (!knownLang || !conversationId) && !knows.noLang) found.push({ kind: 'lang', text: spoken });
      remembered = await userMemory.remember(req.userId, conversation.id, found).catch((e) => { logger.warn('User memory not saved', { message: e.message }); return []; });
    }

    if (aiResponse.quick && req.refundAI) req.refundAI(); // ответ без модели и без закона: вопрос из лимита не берём
    // Free-лимит уже захвачен в checkAIRateLimit (reserve). Успешный ответ (2xx)
    // слот потрачивает; возврат на неуспехе делает res.on('finish') в гейте.
    send(200, {
      message: aiResponse.reply,
      category: aiResponse.category,
      conversationId: conversation.id,
      sources: aiResponse.sources,
      blocks: { ...aiResponse.blocks, lang },
      // беседа выросла за окно, которое читает ИИ: экран предложит сжать её
      context: chatMemory.pressure(conversation, await messagesOf(conversation.id), about),
      remembered,
      savedFiles,
      ...(brief && { matter: { id: brief.id, title: brief.title, client: brief.client } }),
    });
  } catch (err) {
    if (gone) return undefined;
    if (err.code === 'NOT_QUICK') return send(429, req.aiOver);
    if (!(err instanceof legalAi.AiUnavailableError)) {
      if (!live) return next(err);
      if (err.status >= 400 && err.status < 500) return send(err.status, { error: err.message }); // «Не удалось прочитать «скан.jpg»…» — говорим как есть
      logger.error('AI chat failed mid-stream', { message: err.message });
      return send(500, { error: 'Не удалось получить ответ. Попробуйте ещё раз.' });
    }
    // ИИ нет (ключ, баланс, сбой), но база законов работает: отдаём ближайшие статьи вместо пустой ошибки.
    const sources = await lawBase.searchStory(req.body.message).catch(() => []);
    send(err.status, { error: err.message, code: err.code, sources });
  } finally {
    cleanupFiles(); // файлы удаляются на ЛЮБОМ исходе (успех/ошибка)
  }
});

// ─── Один разбор для гостя без входа ─────────────────────────
// POST /api/ai/guest { message } — один ответ ИИ в сутки на IP и общий дневной потолок на всю платформу (AI_GUEST_DAILY_CAP, по умолчанию 200):
// накрутка с многих адресов не съест бюджет. Коды: GUEST_TEXT (400), GUEST_LIMIT (429, этот IP уже спрашивал), GUEST_CAP (503, потолок дня),
// AI_UNAVAILABLE (503, сбой ИИ) — на последние три сайт показывает «запишитесь к юристу». Неуспех попытку не сжигает.
// Ответ: как у /chat/message, плюс claim — одноразовый ключ, по которому после регистрации вопрос и ответ станут первой беседой.
const GUEST_MAX = 600;
const GUEST_CAP = Number(process.env.AI_GUEST_DAILY_CAP) || 200;
const CLAIM_TTL = 24 * 3600;
const guestKey = (claim) => `ai_guest:claim:${claim}`;

router.post('/guest', async (req, res, next) => {
  const live = /application\/x-ndjson/.test(req.headers.accept || '');
  const line = (data) => res.write(`${JSON.stringify(data)}\n`);
  const message = String(req.body?.message ?? req.body?.text ?? '').trim();
  if (message.length < 10 || message.length > GUEST_MAX) {
    return res.status(400).json({ error: `Опишите ситуацию: от 10 до ${GUEST_MAX} знаков`, code: 'GUEST_TEXT', max: GUEST_MAX });
  }
  const counter = getRedis() || pgCounter;
  const day = aiDay();
  const ipKey = `ai_guest:ip:${crypto.createHash('sha256').update(String(req.ip)).digest('hex').slice(0, 24)}:${day}`; // сам адрес не храним
  const allKey = `ai_guest:all:${day}`;
  const taken = [];
  const refund = () => Promise.all(taken.splice(0).map((key) => counter.decr(key))).catch(() => {});
  const take = async (key, max) => {
    const n = await counter.incr(key);
    if (n === 1) await counter.expire(key, 86400);
    taken.push(key);
    return n <= max;
  };
  let gone = false;
  const stop = new AbortController();
  try {
    if (!await take(ipKey, 1)) { await refund(); return res.status(429).json({ error: 'Бесплатный разбор без регистрации — один в день. Зарегистрируйтесь, чтобы продолжить.', code: 'GUEST_LIMIT' }); }
    if (!await take(allKey, GUEST_CAP)) { await refund(); return res.status(503).json({ error: 'ИИ сейчас недоступен. Запишитесь к юристу.', code: 'GUEST_CAP' }); }
    if (live) res.status(200).set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
    const send = (status, body) => { if (!live) return res.status(status).json(body); line({ done: true, status, body: sayBody(body, req.uiLang, status) }); return res.end(); };
    // Гость оборвал соединение: вопрос уже ушёл в ИИ, поэтому попытку НЕ возвращаем — иначе обрывами можно жечь бюджет мимо лимита
    res.on('close', () => { if (!res.writableEnded) { gone = true; stop.abort(); } });
    if (live) line({ stage: 'read' });
    let aiResponse;
    try {
      aiResponse = await aiEngine.ask({ signal: stop.signal, role: 'guest', question: message, lang: chatLang.turnLang({ text: message, ui: req.body.ui }), history: [], files: [], caseBlocks: [], onStage: (stage, data) => { if (live) line({ stage, ...data }); } });
    } catch (err) {
      if (gone) return undefined;
      await refund();
      if (!(err instanceof legalAi.AiUnavailableError)) logger.error('Guest AI failed', { message: err.message });
      return send(503, { error: 'ИИ сейчас недоступен. Запишитесь к юристу.', code: 'AI_UNAVAILABLE', sources: await lawBase.searchStory(message).catch(() => []) });
    }
    if (gone) return undefined;
    if (aiResponse.quick) await refund(); // «привет, как ты» не съедает единственный разбор дня
    // Обмен лежит у нас сутки: при получении беседы текст с сайта не принимаем, его можно подделать. Без Redis ключа нет — ответ всё равно отдаём.
    const redis = getRedis();
    let claim = redis ? crypto.randomBytes(24).toString('hex') : null;
    if (claim) await redis.set(guestKey(claim), JSON.stringify({ question: message, reply: aiResponse.reply, category: aiResponse.category, sources: aiResponse.sources, blocks: aiResponse.blocks }), { EX: CLAIM_TTL }).catch(() => { claim = null; }); // не сохранилось — ключ не выдаём
    return send(200, { message: aiResponse.reply, category: aiResponse.category, sources: aiResponse.sources, blocks: aiResponse.blocks, claim });
  } catch (err) {
    await refund();
    if (gone || res.headersSent) return res.end();
    return next(err);
  }
});

// POST /api/ai/guest/claim { claim } — после входа: вопрос и ответ гостя становятся первой беседой человека. Возвращает { conversationId }.
// Повтор тем же человеком отдаёт ту же беседу; чужой или просроченный ключ — 404 GUEST_CLAIM_GONE.
router.post('/guest/claim', authenticate, async (req, res, next) => {
  try {
    const claim = String(req.body?.claim || '');
    const redis = getRedis();
    const raw = redis && /^[0-9a-f]{48}$/.test(claim) ? await redis.get(guestKey(claim)) : null;
    const gone = () => res.status(404).json({ error: 'Разбор не найден или срок его хранения истёк', code: 'GUEST_CLAIM_GONE' });
    if (!raw) return gone();
    // владельца ключа записываем один раз: второй человек с тем же ключом беседу не получит
    const mine = await redis.set(`${guestKey(claim)}:owner`, req.userId, { NX: true, EX: CLAIM_TTL });
    if (!mine && await redis.get(`${guestKey(claim)}:owner`) !== req.userId) return gone();
    const saved = JSON.parse(raw);
    if (saved.conversationId) return res.json({ conversationId: saved.conversationId });
    if (!mine) return res.status(409).json({ error: 'Беседа создаётся, повторите запрос', code: 'GUEST_CLAIM_BUSY' });
    let conversation;
    try {
      conversation = await AIConversation.sequelize.transaction(async (transaction) => {
        const made = await AIConversation.create({ userId: req.userId, title: saved.question.substring(0, 50) + (saved.question.length > 50 ? '...' : ''), category: saved.category || null }, { transaction });
        await AIMessage.create({ conversationId: made.id, text: saved.question, isUser: true }, { transaction });
        await AIMessage.create({ conversationId: made.id, text: saved.reply, isUser: false, category: saved.category, sources: saved.sources, blocks: saved.blocks }, { transaction });
        return made;
      });
    } catch (err) {
      await redis.del(`${guestKey(claim)}:owner`).catch(() => {}); // не создалось — ключ свободен, человек повторит
      throw err;
    }
    await redis.set(guestKey(claim), JSON.stringify({ conversationId: conversation.id }), { EX: CLAIM_TTL });
    return res.status(201).json({ conversationId: conversation.id });
  } catch (err) {
    return next(err);
  }
});

// GET /api/ai/chat/conversations — list conversations
router.get('/chat/conversations', authenticate, async (req, res, next) => {
  try {
    const conversations = await AIConversation.findAll({
      where: { userId: req.userId },
      order: [['updatedAt', 'DESC']],
      limit: 50,
    });
    // К беседе, из которой собрано досье, прикладываем дело: чат показывает, по какому делу идёт разговор
    const cases = await ClientCase.findAll({ where: { clientId: req.userId, conversationId: conversations.map((c) => c.id) }, attributes: ['id', 'title', 'conversationId'] });
    res.json(conversations.map((c) => ({ ...c.toJSON(), clientCase: cases.find((x) => x.conversationId === c.id) || null })));
  } catch (err) {
    next(err);
  }
});

// ─── Что elex помнит обо мне (services/userMemory) ───
const memoryOf = async (userId) => {
  const user = await User.findByPk(userId, { attributes: ['aiMemory', 'aiMemoryAt'] });
  const facts = await AIFact.findAll({ where: { userId }, include: [{ model: AIConversation, as: 'conversation', attributes: ['id', 'title'] }], order: [['createdAt', 'ASC']] });
  return { on: user.aiMemory, at: user.aiMemoryAt, facts: facts.map(({ id, kind, text, createdAt, conversation }) => ({ id, kind, text, createdAt, conversation })) };
};

router.get('/chat/memory', authenticate, async (req, res, next) => {
  try { res.json(await memoryOf(req.userId)); } catch (err) { next(err); }
});

// PUT /api/ai/chat/memory { on } — согласие на память или отказ. Выключил — всё запомненное стирается.
router.put('/chat/memory', authenticate, async (req, res, next) => {
  try {
    if (typeof req.body?.on !== 'boolean') return res.status(400).json({ error: 'Обновите страницу и ответьте ещё раз' });
    if (req.userRole !== 'client') return res.status(403).json({ error: 'Доступ запрещён' });
    await User.sequelize.transaction(async (transaction) => {
      const user = await User.findByPk(req.userId, { transaction });
      const { aiMemoryNoLang, ...settings } = user.settings || {};
      await user.update({ aiMemory: req.body.on, aiMemoryAt: new Date(), settings }, { transaction });
      if (!req.body.on) await AIFact.destroy({ where: { userId: req.userId }, transaction });
    });
    return res.json(await memoryOf(req.userId));
  } catch (err) { return next(err); }
});

// DELETE /api/ai/chat/memory — забыть всё, память остаётся включённой
router.delete('/chat/memory', authenticate, async (req, res, next) => {
  try { await AIFact.destroy({ where: { userId: req.userId } }); res.json({ ok: true }); } catch (err) { next(err); }
});

// DELETE /api/ai/chat/memory/:id — забыть одну строку; уже стёртая — тоже успех
router.delete('/chat/memory/:id', authenticate, async (req, res, next) => {
  try {
    const fact = /^[0-9a-f-]{36}$/i.test(req.params.id) && await AIFact.findOne({ where: { id: req.params.id, userId: req.userId } });
    if (fact?.kind === 'lang') {
      // язык слышен в каждом сообщении: без отметки он вернулся бы следующим же ответом
      const user = await User.findByPk(req.userId);
      await user.update({ settings: { ...user.settings, aiMemoryNoLang: true } });
    }
    if (fact) await fact.destroy();
    res.json({ ok: true });
  } catch (err) { next(err); }
});

// GET /api/ai/chat/history/:conversationId — conversation history
// GET /api/ai/chat/stale?days=30 — сколько бесед сотрёт такой срок хранения прямо сейчас
router.get('/chat/stale', authenticate, async (req, res, next) => {
  try {
    const days = Number(req.query.days);
    if (![30, 90].includes(days)) return res.status(400).json({ error: 'Срок хранения: 30 или 90 дней' });
    res.json({ count: (await require('../services/reminderService').staleChats(req.userId, days)).length });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/ai/chat/conversations — стереть все свои беседы разом
router.delete('/chat/conversations', authenticate, async (req, res, next) => {
  try {
    const ids = (await AIConversation.findAll({ where: { userId: req.userId }, attributes: ['id'], raw: true })).map((c) => c.id);
    await AIConversation.sequelize.transaction(async (transaction) => {
      await ClientCase.update({ conversationId: null }, { where: { conversationId: ids, clientId: req.userId }, transaction });
      await AIMessage.destroy({ where: { conversationId: ids }, transaction });
      await AIConversation.destroy({ where: { id: ids }, transaction });
    });
    res.json({ deleted: ids.length });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/ai/chat/conversations/:conversationId — человек стирает свою беседу насовсем
router.delete('/chat/conversations/:conversationId', authenticate, async (req, res, next) => {
  try {
    const id = req.params.conversationId;
    const own = /^[0-9a-f-]{36}$/i.test(id) && await AIConversation.findOne({ where: { id, userId: req.userId } });
    if (!own) return res.status(404).json({ error: 'Диалог не найден' });
    await AIConversation.sequelize.transaction(async (transaction) => {
      // Дело остаётся, у него просто больше нет этой переписки
      await ClientCase.update({ conversationId: null }, { where: { conversationId: id, clientId: req.userId }, transaction });
      await AIMessage.destroy({ where: { conversationId: id }, transaction });
      await own.destroy({ transaction });
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/chat/history/:conversationId', authenticate, async (req, res, next) => {
  try {
    // БЕЗОПАСНОСТЬ: отдаём историю только владельцу диалога (IDOR)
    const conversation = await AIConversation.findByPk(req.params.conversationId);
    if (!conversation || conversation.userId !== req.userId) {
      return res.status(404).json({ error: 'Диалог не найден' });
    }
    const messages = await AIMessage.findAll({
      where: { conversationId: req.params.conversationId },
      order: [['createdAt', 'ASC']],
    });
    // старые ответы хранят подписи этапов elex с внутренними названиями — отдаём без них
    res.json(withCarried(messages.map((m) => m.toJSON()).map((m) => (m.isUser ? m : { ...m, text: dropService(m.text), blocks: m.blocks && Object.fromEntries(Object.entries(m.blocks).map(([k, v]) => [k, typeof v === 'string' ? dropService(v) : v])) })).map((m) => (m.blocks?.trace ? { ...m, blocks: { ...m.blocks, trace: cleanTrace(m.blocks.trace) } } : m))));
  } catch (err) {
    next(err);
  }
});

// POST /api/ai/chat/conversations/:conversationId/compact — сжать беседу в память по кнопке: переписка остаётся, ИИ дальше видит память и последние реплики
router.post('/chat/conversations/:conversationId/compact', authenticate, async (req, res, next) => {
  try {
    const conversation = await AIConversation.findByPk(req.params.conversationId);
    if (!conversation || conversation.userId !== req.userId) return res.status(404).json({ error: 'Диалог не найден' });
    const messages = await messagesOf(conversation.id);
    const last = await AIMessage.findOne({ where: { conversationId: conversation.id, isUser: false }, order: [['createdAt', 'DESC']] });
    const lang = ['ru', 'uz', 'uzl', 'en'].includes(last?.blocks?.lang) ? last.blocks.lang : chatLang.turnLang({ text: '', ui: req.body?.ui });
    try {
      conversation.memory = await chatMemory.compact(conversation, messages, lang);
    } catch (err) {
      logger.warn('Chat compact failed', { message: err.message });
      return res.status(503).json({ error: 'Не удалось сжать разговор. Попробуйте ещё раз.', code: 'COMPACT_FAILED' });
    }
    await conversation.save();
    res.json({ memory: conversation.memory, context: chatMemory.pressure(conversation, messages) });
  } catch (err) {
    next(err);
  }
});

// POST /api/ai/chat/law-explain { ref, lang } — пояснение нормы простыми словами на языке ответа, когда человек раскрыл карточку закона.
// Вопрос из дневного лимита не тратит, поэтому свой потолок в час
const explainLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 60, keyGenerator: (req) => req.userId || req.ip, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Слишком много пояснений подряд. Попробуйте позже.' },
});
router.post('/chat/law-explain', authenticate, explainLimiter, async (req, res, next) => {
  try {
    const { ref, lang } = req.body || {};
    if (typeof ref !== 'string' || !ref.trim() || ref.length > 500 || !['ru', 'uz', 'uzl', 'en'].includes(lang)) return res.status(400).json({ error: 'Нужны ref и lang' });
    const text = await lawCards.explain({ userId: req.userId, ref, lang });
    return text ? res.json({ text }) : res.status(404).json({ error: 'Такой нормы нет под вашими ответами' });
  } catch (err) {
    if (err instanceof legalAi.AiUnavailableError) return res.status(err.status).json({ error: err.message, code: err.code });
    return next(err);
  }
});

// POST /api/ai/chat/conversations/:conversationId/feedback — человек отмечает, помог ли ответ ИИ
router.post('/chat/conversations/:conversationId/feedback', authenticate, async (req, res, next) => {
  try {
    const { text, helpful, pinned } = req.body;
    // одна отметка за раз: оценка или «закрепить»
    const mark = typeof pinned === 'boolean' ? { pinned } : { helpful };
    if (typeof Object.values(mark)[0] !== 'boolean' || typeof text !== 'string' || !text) return res.status(400).json({ error: 'Укажите ответ и оценку' });
    const conversation = /^[0-9a-f-]{36}$/i.test(req.params.conversationId) && await AIConversation.findOne({ where: { id: req.params.conversationId, userId: req.userId } });
    // экран видит старый ответ без служебной строки (dropService), поэтому сверяем с тем же видом
    const answer = conversation && (await AIMessage.findAll({ where: { conversationId: conversation.id, isUser: false }, order: [['createdAt', 'DESC']] })).find((m) => dropService(m.text) === text || m.text === text);
    if (!answer) return res.status(404).json({ error: 'Ответ не найден' });
    await answer.update(mark);
    if (mark.helpful === false) logger.warn('AI answer marked not helpful', { messageId: answer.id, category: answer.category });
    res.json({ id: answer.id, helpful: answer.helpful, pinned: answer.pinned });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
