const router = require('express').Router();
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { authenticate } = require('../middleware/auth');
const { AIConversation, AIMessage, ClientCase } = require('../models');
const { checkAIRateLimit } = require('../middleware/aiLimit');
const legalAi = require('../services/legalAi');
const aiEngine = require('../services/aiEngine');
const logger = require('../config/logger');
const { carrySources, withCarried } = require('../services/carrySources');
const lawBase = require('../services/lawBase');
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

// Прошлые реплики для модели: последние 20, начиная с вопроса человека.
const historyOf = async (conversationId) => {
  const messages = (await AIMessage.findAll({ where: { conversationId }, order: [['createdAt', 'DESC']], limit: 20 })).reverse();
  const first = messages.findIndex((m) => m.isUser);
  return first < 0 ? [] : messages.slice(first).map((m) => ({ role: m.isUser ? 'user' : 'assistant', content: m.text }));
};

// ─── POST /api/ai/chat/message — send message (with optional files) ───
router.post('/chat/message', authenticate, checkAIRateLimit, upload.array('files', 5), validateUploadSignatures(AI_ATTACHMENT_EXTENSIONS), async (req, res, next) => {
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
    line({ done: true, status, body });
    return res.end();
  };
  // Человек нажал «Стоп» или закрыл страницу до ответа: слот лимита возвращаем, обмен в беседу не пишем
  let gone = false;
  const stop = new AbortController(); // и ИИ дальше не работает: ответ уже некому читать
  res.on('close', () => { if (!res.writableEnded) { gone = true; stop.abort(); if (req.refundAI) req.refundAI(); } });
  try {
    const { message, conversationId } = req.body;
    if (!message || !message.trim()) {
      // файлы почистит finally
      return send(400, { error: 'Сообщение не может быть пустым' });
    }

    // Find or create conversation
    let conversation;
    if (conversationId) {
      conversation = await AIConversation.findByPk(conversationId);
      // БЕЗОПАСНОСТЬ: нельзя писать в чужой диалог (IDOR)
      if (conversation && conversation.userId !== req.userId) {
        return send(403, { error: 'Нет доступа к этому диалогу' });
      }
    }

    const attachments = uploaded.map((f) => ({ path: f.path, name: decodeUploadFilename(f.originalname) }));
    const legalCase = conversation && await ClientCase.findOne({ where: { conversationId: conversation.id, clientId: req.userId } });
    // Ход работы хранится вместе с ответом: когда начался каждый этап (мс от начала) и сколько статей найдено
    const run = { t0: Date.now(), log: [{ stage: 'read', t: 0 }] };
    if (live) line({ stage: 'read' }); // первый байт сразу: шлюз не рвёт долгий ответ
    const aiResponse = await aiEngine.ask({
      signal: stop.signal,
      onStage: (stage, data) => {
        // note — что именно делает ИИ своими словами; первая такая строка заменяет безымянное «Читаю вопрос»
        const last = run.log[run.log.length - 1];
        if (data?.note && last.stage === stage && !last.note) last.note = data.note;
        else if (last.stage !== stage || (data?.note && last.note !== data.note)) run.log.push({ stage, t: Date.now() - run.t0, ...(data?.note && { note: data.note }) });
        if (data?.found != null) run.found = data.found;
        if (live) line({ stage, ...data });
      },
      question: message,
      history: conversation ? await historyOf(conversation.id) : [],
      files: attachments,
      caseBlocks: legalCase ? await caseBlocks(legalCase) : [],
    });

    // В базу пишем только состоявшийся обмен: при сбое ИИ не остаётся вопроса без ответа.
    if (gone) return undefined;
    if (conversation && !aiResponse.sources?.length) {
      const past = await AIMessage.findAll({ where: { conversationId: conversation.id, isUser: false }, order: [['createdAt', 'DESC']], limit: 20 });
      aiResponse.sources = carrySources(aiResponse.reply, [], past.flatMap((m) => m.sources || []));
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
      blocks: { ...aiResponse.blocks, trace: { t0: 0, end: Date.now() - run.t0, log: run.log, ...(run.found != null ? { found: run.found } : {}) } },
    });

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

    // Free-лимит уже захвачен в checkAIRateLimit (reserve). Успешный ответ (2xx)
    // слот потрачивает; возврат на неуспехе делает res.on('finish') в гейте.
    send(200, {
      message: aiResponse.reply,
      category: aiResponse.category,
      conversationId: conversation.id,
      sources: aiResponse.sources,
      blocks: aiResponse.blocks,
      engine: aiResponse.engine,
      savedFiles,
    });
  } catch (err) {
    if (gone) return undefined;
    if (!(err instanceof legalAi.AiUnavailableError)) {
      if (!live) return next(err);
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
    res.json(withCarried(messages.map((m) => m.toJSON()))); // и переводам, сохранённым раньше без статей
  } catch (err) {
    next(err);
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
    const answer = conversation && await AIMessage.findOne({ where: { conversationId: conversation.id, isUser: false, text }, order: [['createdAt', 'DESC']] });
    if (!answer) return res.status(404).json({ error: 'Ответ не найден' });
    await answer.update(mark);
    if (mark.helpful === false) logger.warn('AI answer marked not helpful', { messageId: answer.id, category: answer.category });
    res.json({ id: answer.id, helpful: answer.helpful, pinned: answer.pinned });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
