const router = require('express').Router();
const { decodeUploadFilename } = require('../utils/uploadFilename');
const legalAi = require('../services/legalAi');
const aiProgress = require('../services/aiProgress');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const rateLimit = require('express-rate-limit');
const { Op } = require('sequelize');
const { sequelize, Document, ClientCase, CaseAuditEvent } = require('../models');
const { authenticate } = require('../middleware/auth');
const notificationService = require('../services/notificationService');
const { DOCUMENT_EXTENSIONS, fileFilterFor, validateUploadSignatures, cleanupUploadedFiles, createWithinUploadQuota } = require('../services/uploadSecurity');

// Лимит на AI-анализ документов (защита от неограниченных платных вызовов Claude).
// Ключ — пользователь (не IP), поэтому ставится ПОСЛЕ authenticate.
const aiCheckLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 час
  max: 15,
  keyGenerator: (req) => req.userId || req.ip,
  message: { error: 'Слишком много запросов на анализ, попробуйте позже' },
  standardHeaders: true,
  legacyHeaders: false,
});

// Ensure uploads directory exists (не крашим старт, если ФС read-only —
// в проде путь задаётся UPLOAD_DIR и указывает на записываемый volume).
const uploadDir = process.env.UPLOAD_DIR || './uploads';
try {
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
} catch (e) {
  console.error(`[documents] не удалось создать uploadDir "${uploadDir}": ${e.message}`);
}

// Multer config
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => {
    const uniqueName = Date.now() + '-' + Math.round(Math.random() * 1E9) + path.extname(file.originalname);
    cb(null, uniqueName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 10 * 1024 * 1024 },
  fileFilter: fileFilterFor(DOCUMENT_EXTENSIONS),
});

// GET /api/documents — list user documents
router.get('/', authenticate, async (req, res, next) => {
  try {
    const paged = req.query.page !== undefined || req.query.limit !== undefined;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const where = { userId: req.userId };
    if (req.query.status && ['pending', 'verified', 'issues', 'rejected'].includes(req.query.status)) where.status = req.query.status;
    if (req.query.category) where.category = String(req.query.category).trim().slice(0, 50);
    if (req.query.caseId) where.clientCaseId = req.query.caseId;
    if (req.query.archived === 'true') where.archivedAt = { [Op.ne]: null };
    else if (req.query.archived !== 'all') where.archivedAt = null;
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 100) : '';
    if (search) where.name = { [Op.iLike]: `%${search.replace(/[\\%_]/g, '\\$&')}%` };
    const query = {
      where,
      order: [['createdAt', 'DESC']],
    };
    if (paged) Object.assign(query, { limit, offset: (page - 1) * limit });
    // Файл пришёл от юриста (отчёт или лист по его шаблону): помечаем именем. shortcut: источник берётся из уведомления об отчёте и из запроса листа; появится третий вид — завести поле у документа
    const { Notification, User, SheetRequest } = require('../models');
    const notes = await Notification.findAll({ where: { userId: req.userId, type: 'client_report' }, attributes: ['metadata'], order: [['createdAt', 'DESC']], limit: 200 });
    const by = new Map(notes.filter((n) => n.metadata?.documentId && n.metadata.by).map((n) => [n.metadata.documentId, n.metadata.by]));
    const reports = new Set(by.keys());
    const chats = new Map(notes.filter((n) => n.metadata?.documentId && n.metadata.chatId).map((n) => [n.metadata.documentId, n.metadata.chatId]));
    for (const s of await SheetRequest.findAll({ where: { clientId: req.userId, status: 'filled', clientDocumentId: { [Op.ne]: null } }, attributes: ['clientDocumentId', 'lawyerId'], limit: 200 })) by.set(s.clientDocumentId, s.lawyerId);
    const fromLawyerCount = by.size ? await Document.count({ where: { userId: req.userId, archivedAt: null, id: [...by.keys()] } }) : 0;
    // счётчики папок по всем документам под текущим поиском, а не по открытой странице
    const { category: _category, ...countWhere } = where;
    const categoryCounts = {};
    for (const r of await Document.findAll({ where: countWhere, attributes: ['category', [sequelize.fn('COUNT', sequelize.col('id')), 'n']], group: ['category'], raw: true })) {
      const key = (r.category && r.category.trim()) || 'Другое';
      categoryCounts[key] = (categoryCounts[key] || 0) + Number(r.n);
    }
    if (req.query.fromLawyer === 'true') where.id = [...by.keys()];
    const { rows: found, count } = await Document.findAndCountAll(query);
    const names = new Map((by.size ? await User.findAll({ where: { id: [...new Set(by.values())] }, attributes: ['id', 'name'] }) : []).map((u) => [u.id, u.name]));
    const rows = found.map((d) => ({ ...d.toJSON(), fromLawyer: names.get(by.get(d.id)) || null, lawyerReport: reports.has(d.id), chatId: chats.get(d.id) || null }));
    res.json(paged ? { documents: rows, fromLawyerCount, categoryCounts, page, limit, total: count, totalPages: Math.ceil(count / limit) } : rows);
  } catch (err) {
    next(err);
  }
});

router.patch('/:id/rename', authenticate, async (req, res, next) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim().slice(0, 255) : '';
    if (!name) return res.status(400).json({ error: 'Название документа обязательно' });
    const document = await Document.findOne({ where: { id: req.params.id, userId: req.userId } });
    if (!document) return res.status(404).json({ error: 'Документ не найден' });
    const previousName = document.name;
    await document.update({ name });
    if (document.clientCaseId) await CaseAuditEvent.create({ clientCaseId: document.clientCaseId, actorUserId: req.userId, eventType: 'document_renamed', metadata: { documentId: document.id, previousName, name } });
    res.json(document);
  } catch (error) { next(error); }
});

router.patch('/:id/archive', authenticate, async (req, res, next) => {
  try {
    if (typeof req.body.archived !== 'boolean') return res.status(400).json({ error: 'Поле archived должно быть boolean' });
    const document = await Document.findOne({ where: { id: req.params.id, userId: req.userId } });
    if (!document) return res.status(404).json({ error: 'Документ не найден' });
    await document.update({ archivedAt: req.body.archived ? new Date() : null });
    if (document.clientCaseId) await CaseAuditEvent.create({ clientCaseId: document.clientCaseId, actorUserId: req.userId, eventType: req.body.archived ? 'document_archived' : 'document_unarchived', metadata: { documentId: document.id } });
    res.json(document);
  } catch (error) { next(error); }
});

router.patch('/:id/case', authenticate, async (req, res, next) => {
  try {
    const caseId = req.body.caseId || null;
    const result = await sequelize.transaction(async (transaction) => {
      const document = await Document.findOne({ where: { id: req.params.id, userId: req.userId }, transaction, lock: transaction.LOCK.UPDATE });
      if (!document) return { missing: true };
      if (caseId) {
        const destination = await ClientCase.findOne({ where: { id: caseId, clientId: req.userId }, transaction, lock: transaction.LOCK.UPDATE });
        if (!destination) return { missingCase: true };
      }
      const previousCaseId = document.clientCaseId;
      await document.update({ clientCaseId: caseId }, { transaction });
      if (previousCaseId && previousCaseId !== caseId) {
        await CaseAuditEvent.create({ clientCaseId: previousCaseId, actorUserId: req.userId, eventType: 'document_unlinked', metadata: { documentId: document.id } }, { transaction });
      }
      if (caseId && previousCaseId !== caseId) {
        await CaseAuditEvent.create({ clientCaseId: caseId, actorUserId: req.userId, eventType: 'document_linked', metadata: { documentId: document.id } }, { transaction });
      }
      return { document, linked: Boolean(caseId && previousCaseId !== caseId) };
    });
    if (result.missing) return res.status(404).json({ error: 'Документ не найден' });
    if (result.missingCase) return res.status(404).json({ error: 'Дело не найдено' });
    if (result.linked) notificationService.caseDocumentAdded(caseId, req.user?.name, result.document.name);
    return res.json(result.document);
  } catch (error) { return next(error); }
});

// POST /api/documents/upload — upload a document
router.post('/upload', authenticate, upload.single('file'), validateUploadSignatures(DOCUMENT_EXTENSIONS), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Файл не загружен' });
    }
    let metadata = {};
    try { metadata = req.body.metadata ? JSON.parse(req.body.metadata) : {}; }
    catch {
      cleanupUploadedFiles(req);
      return res.status(400).json({ error: 'Некорректные метаданные документа' });
    }

    // Категория (папка) — необязательна; ограничиваем длину, пустую → null
    let category = null;
    if (typeof metadata.category === 'string' && metadata.category.trim()) {
      category = metadata.category.trim().slice(0, 50);
    }

    const document = await createWithinUploadQuota({
      Model: Document, where: { userId: req.userId }, maxFiles: 100, maxBytes: 250 * 1024 * 1024,
      values: {
        userId: req.userId, name: decodeUploadFilename(req.file.originalname),
        type: path.extname(req.file.originalname).replace('.', '').toUpperCase(),
        size: req.file.size, path: req.file.path, status: 'pending', category,
      },
    });
    if (!document) {
      cleanupUploadedFiles(req);
      return res.status(413).json({ error: 'Превышен лимит хранилища документов' });
    }

    res.status(201).json(document);
  } catch (err) {
    cleanupUploadedFiles(req);
    next(err);
  }
});

// POST /api/documents/compare — две версии договора (поля before и after), файлы не сохраняются
const compareLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 30, keyGenerator: (req) => req.userId || req.ip, message: { error: 'Слишком много сравнений, попробуйте позже' }, standardHeaders: true, legacyHeaders: false });
const COMPARE_EXTENSIONS = ['.docx', '.pdf', '.txt'];
router.post('/compare', authenticate, compareLimiter, upload.fields([{ name: 'before', maxCount: 1 }, { name: 'after', maxCount: 1 }]), validateUploadSignatures(COMPARE_EXTENSIONS), async (req, res, next) => {
  try {
    const files = ['before', 'after'].map((field) => req.files?.[field]?.[0]);
    if (files.some((f) => !f)) return res.status(400).json({ error: 'Загрузите две версии договора' });
    res.json(await require('../services/contractCompare').compareFiles(files.map((f) => ({ path: f.path, name: decodeUploadFilename(f.originalname) }))));
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message });
    next(err);
  } finally {
    cleanupUploadedFiles(req);
  }
});

// POST /api/documents/:id/template — свой DOCX из «Документов» становится листом с пробелами (без ИИ)
router.post('/:id/template', authenticate, async (req, res, next) => {
  try {
    const { title, body, blanks } = await require('../services/docxTemplate').loadTemplate(req.userId, req.params.id);
    res.json({ title, body, blanks });
  } catch (err) {
    if (err.status < 500) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// POST /api/documents/:id/template/fill — значения с листа подставляются в исходный файл, оформление сохраняется
router.post('/:id/template/fill', authenticate, async (req, res, next) => {
  try {
    const { loadTemplate, fillDocx, storeDocx } = require('../services/docxTemplate');
    const { document, title } = await loadTemplate(req.userId, req.params.id);
    const file = await fillDocx(await fs.promises.readFile(document.path), req.body.values);
    res.status(201).json(await storeDocx(req.userId, req.body.title || title, file, 'Другое'));
  } catch (err) {
    if (err.status < 500) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

// DELETE /api/documents/:id — delete a document
router.delete('/:id', authenticate, async (req, res, next) => {
  try {
    const document = await Document.findOne({
      where: { id: req.params.id, userId: req.userId },
    });

    if (!document) {
      return res.status(404).json({ error: 'Документ не найден' });
    }

    // Delete file from disk
    if (document.path && fs.existsSync(document.path)) {
      fs.unlinkSync(document.path);
    }

    await document.destroy();
    res.json({ message: 'Документ удалён' });
  } catch (err) {
    next(err);
  }
});

// GET /api/documents/:id/download — download the original file
router.get('/:id/download', authenticate, async (req, res, next) => {
  try {
    const document = await Document.findOne({
      where: { id: req.params.id, userId: req.userId },
    });

    if (!document) {
      return res.status(404).json({ error: 'Документ не найден' });
    }

    if (!document.path || !fs.existsSync(document.path)) {
      return res.status(404).json({ error: 'Файл не найден на сервере' });
    }

    if (document.clientCaseId) await CaseAuditEvent.create({ clientCaseId: document.clientCaseId, actorUserId: req.userId, eventType: 'document_accessed', metadata: { documentId: document.id } });

    res.download(document.path, document.name || path.basename(document.path));
  } catch (err) {
    next(err);
  }
});

// GET /api/documents/:id/ai-check/progress — этап идущей проверки: экран опрашивает, пока ждёт ответа POST
router.get('/:id/ai-check/progress', authenticate, async (req, res, next) => {
  try {
    const document = await Document.findOne({ where: { id: req.params.id, userId: req.userId }, attributes: ['id'] });
    if (!document) return res.status(404).json({ error: 'Документ не найден' });
    res.json({ progress: aiProgress.get(`doc:${document.id}`) });
  } catch (err) {
    next(err);
  }
});

// POST /api/documents/:id/ai-check — AI analysis of document via Claude
router.post('/:id/ai-check', authenticate, aiCheckLimiter, async (req, res, next) => {
  try {
    const document = await Document.findOne({
      where: { id: req.params.id, userId: req.userId },
    });

    if (!document) {
      return res.status(404).json({ error: 'Документ не найден' });
    }

    // Read file from disk
    const filePath = document.path;
    if (!filePath || !fs.existsSync(filePath)) {
      return res.status(400).json({ error: 'Файл не найден на диске' });
    }

    // Сторона договора — только буквы и пробелы: текст уходит в задание модели
    const side = String(req.body?.side || '').replace(/[^\p{L}\s-]/gu, '').trim().slice(0, 60);
    const key = `doc:${document.id}`;
    const result = await legalAi.analyzeDocument({ path: filePath, name: document.name }, side, aiProgress.tracker(key))
      .finally(() => aiProgress.clear(key));
    if (side) result.side = side;

    document.aiAnalysis = { ...result, notes: document.aiAnalysis?.notes }; // справки из бота не затираем
    document.status = result.score >= 80 ? 'verified' : result.score >= 50 ? 'issues' : 'rejected';
    await document.save();

    // Notify user about analysis completion
    notificationService.notifyDocumentAnalyzed(req.userId, document.name, result.score);

    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
