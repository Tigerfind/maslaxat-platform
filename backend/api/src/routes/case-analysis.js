const router = require('express').Router();
const multer = require('multer');
const path = require('path');
const { Op } = require('sequelize');
const { sequelize, AIConversation, CaseAuditEvent, ClientCase, Document } = require('../models');
const { authenticate, authorize } = require('../middleware/auth');
const { checkAIRateLimit } = require('../middleware/aiLimit');
const { decodeUploadFilename } = require('../utils/uploadFilename');
const {
  DOCUMENT_EXTENSIONS, fileFilterFor, validateUploadSignatures, cleanupUploadedFiles, createWithinUploadQuota,
} = require('../services/uploadSecurity');
const {
  MAX_DOCUMENTS, STALE_MS, analysisView, boardView, documentsOf, runAnalysis, titleFrom,
} = require('../services/caseAnalysisService');
const { wordsFor } = require('../services/caseWords');
const { sendChain } = require('../services/chainPdf');

const EXTENSIONS = DOCUMENT_EXTENSIONS.filter((ext) => ext !== '.doc'); // старый DOC прочитать нечем

const upload = [
  multer({
    storage: multer.diskStorage({
      destination: process.env.UPLOAD_DIR || './uploads',
      filename: (req, file, cb) => cb(null, `${Date.now()}-${Math.round(Math.random() * 1e9)}${path.extname(file.originalname).toLowerCase()}`),
    }),
    limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 10 * 1024 * 1024, files: MAX_DOCUMENTS },
    fileFilter: fileFilterFor(EXTENSIONS),
  }).array('files', MAX_DOCUMENTS),
  // Запрос без файлов приходит как JSON: multer его пропускает, req.files остаётся пустым
  (req, res, next) => { req.files = req.files || []; next(); },
  validateUploadSignatures(EXTENSIONS),
];

const audit = (clientCaseId, actorUserId, eventType, metadata = {}) =>
  CaseAuditEvent.create({ clientCaseId, actorUserId, eventType, metadata });

const attachFiles = async (req, clientCase) => {
  while (req.files.length) {
    const file = req.files[0];
    const document = await createWithinUploadQuota({
      Model: Document, where: { userId: req.userId }, maxFiles: 100, maxBytes: 250 * 1024 * 1024,
      values: {
        userId: req.userId, clientCaseId: clientCase.id, name: decodeUploadFilename(file.originalname),
        type: path.extname(file.originalname).slice(1).toUpperCase(), size: file.size, path: file.path, status: 'pending',
      },
    });
    if (!document) throw Object.assign(new Error('Превышен лимит хранилища документов'), { status: 413 });
    req.files.shift(); // файл теперь принадлежит делу, при ошибке дальше его не удаляем
    await audit(clientCase.id, req.userId, 'document_linked', { documentId: document.id });
    require('../services/notificationService').caseDocumentAdded(clientCase.id, req.user?.name, document.name);
  }
};

// Чужое дело и несуществующее неотличимы: 404
const loadCase = async (req, res, next) => {
  try {
    const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(req.params.id);
    req.clientCase = uuid && await ClientCase.findOne({ where: { id: req.params.id, clientId: req.userId } });
    if (!req.clientCase) return res.status(404).json({ error: 'Дело не найдено' });
    next();
  } catch (err) {
    next(err);
  }
};

// POST /api/client/cases/analyze — новое дело из рассказа и/или документов, разбор стартует сразу
router.post('/analyze', authenticate, authorize('client'), checkAIRateLimit, upload, async (req, res, next) => {
  let clientCase;
  try {
    const description = String(req.body.description || '').trim().slice(0, 20000);
    if (description.length < 20 && !req.files.length) {
      return res.status(400).json({ error: 'Опишите ситуацию в паре предложений или приложите документ' });
    }
    clientCase = await ClientCase.create({ clientId: req.userId, description, title: titleFrom(description), status: 'in_progress' });
    await audit(clientCase.id, req.userId, 'case_created', { status: clientCase.status });
    await attachFiles(req, clientCase);
    await clientCase.update({ analysisStatus: 'analyzing', analysisStartedAt: new Date() });
    runAnalysis(clientCase, req.refundAI);
    res.status(201).json(analysisView(clientCase));
  } catch (err) {
    cleanupUploadedFiles(req);
    next(err);
  }
});

router.get('/:id/analysis', authenticate, authorize('client'), loadCase, (req, res, next) => boardView(req.clientCase, req.uiLang).then((view) => res.json(view), next));

// POST — вместе со схемой с экрана (body.scene): где стоят листы и как идут нити
const chainPdf = (req, res, next) => {
  if (!req.clientCase.analysis?.chain?.length) return res.status(404).json({ error: 'Цепочки дела ещё нет: сначала разберите дело' });
  return sendChain(res, req.clientCase, { scene: req.body?.scene, lang: req.uiLang }).catch(next);
};
router.route('/:id/chain.pdf').all(authenticate, authorize('client'), loadCase).get(chainPdf).post(chainPdf);

// POST /api/client/cases/:id/words — доска на языке экрана: переводится один раз, дальше берётся из дела
router.post('/:id/words', authenticate, authorize('client'), loadCase, (req, res, next) => wordsFor(req.clientCase, req.uiLang).then((x) => res.json(x), next));

// POST /api/client/cases/:id/analyze — дополнить дело фактами или файлами и разобрать (заново)
router.post('/:id/analyze', authenticate, authorize('client'), loadCase, checkAIRateLimit, upload, async (req, res, next) => {
  try {
    const { clientCase } = req;
    const extra = String(req.body.extra || '').trim().slice(0, 10000);
    const have = (await documentsOf(clientCase)).length;
    if (have + req.files.length > MAX_DOCUMENTS) {
      cleanupUploadedFiles(req);
      return res.status(400).json({ error: `ИИ разбирает до ${MAX_DOCUMENTS} документов в деле. Уберите лишние в архив.` });
    }
    if (!have && !req.files.length && `${clientCase.description || ''}${extra}`.length < 20) {
      return res.status(400).json({ error: 'Опишите ситуацию в паре предложений или приложите документ' });
    }
    // Один разбор за раз: условие в самом UPDATE, второй клик получит 409
    const [, [started]] = await ClientCase.update({
      analysisStatus: 'analyzing', analysisError: null, analysisStartedAt: new Date(),
      ...(extra ? { description: [clientCase.description, extra].filter(Boolean).join('\n\nДополнение: ') } : {}),
    }, {
      where: {
        id: clientCase.id,
        [Op.or]: [
          { analysisStatus: { [Op.is]: null } },
          { analysisStatus: ['ready', 'failed'] },
          { analysisStartedAt: { [Op.lt]: new Date(Date.now() - STALE_MS) } },
        ],
      },
      returning: true,
    });
    if (!started) {
      cleanupUploadedFiles(req);
      return res.status(409).json({ error: 'Дело уже разбирается' });
    }
    try {
      await attachFiles(req, started);
    } catch (err) {
      await started.update({ analysisStatus: 'failed', analysisError: 'Документы не сохранились. Попробуйте ещё раз.' });
      throw err;
    }
    runAnalysis(started, req.refundAI);
    res.json(analysisView(started));
  } catch (err) {
    cleanupUploadedFiles(req);
    next(err);
  }
});

// PATCH /api/client/cases/:id/steps — отметки о выполненных шагах
router.patch('/:id/steps', authenticate, authorize('client'), loadCase, async (req, res, next) => {
  try {
    const steps = req.clientCase.analysis?.steps?.length || 0;
    const done = req.body.doneSteps;
    if (!Array.isArray(done) || !done.every((i) => Number.isInteger(i) && i >= 0 && i < steps)) {
      return res.status(400).json({ error: 'Неверный список шагов' });
    }
    await req.clientCase.update({ doneSteps: [...new Set(done)] });
    res.json(analysisView(req.clientCase));
  } catch (err) {
    next(err);
  }
});

// PUT /api/client/cases/:id/board — свои листы и нити на доске дела
router.put('/:id/board', authenticate, authorize('client'), loadCase, async (req, res, next) => {
  try {
    res.json(await require('../services/caseBoard').save(req.clientCase, req.body, 'client'));
  } catch (err) {
    next(err);
  }
});

// POST /api/client/cases/:id/board/ask — вопрос по делу рядом с доской: ответ и ссылки на листы
router.post('/:id/board/ask', authenticate, authorize('client'), loadCase, checkAIRateLimit, async (req, res, next) => {
  try {
    res.json(await require('../services/caseBoardAsk').ask(req.clientCase, req.body));
  } catch (err) {
    next(err);
  }
});

// POST /api/client/cases/:id/chat — диалог по делу: ИИ видит документы и разбор
router.post('/:id/chat', authenticate, authorize('client'), loadCase, async (req, res, next) => {
  try {
    const conversationId = await sequelize.transaction(async (transaction) => {
      const clientCase = await ClientCase.findByPk(req.clientCase.id, { transaction, lock: transaction.LOCK.UPDATE });
      if (!clientCase.conversationId) {
        const conversation = await AIConversation.create({ userId: req.userId, title: clientCase.title, category: clientCase.analysis?.category }, { transaction });
        await clientCase.update({ conversationId: conversation.id }, { transaction });
      }
      return clientCase.conversationId;
    });
    res.json({ conversationId });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
