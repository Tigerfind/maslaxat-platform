const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { CaseAuditEvent, ClientCase, Document } = require('../models');
const { authenticate, authorize } = require('../middleware/auth');
const { checkAIRateLimit } = require('../middleware/aiLimit');
const legalAi = require('../services/legalAi');
const { caseBlocks } = require('../services/caseAnalysisService');
const { toDocx } = require('../services/docx');
const { createWithinUploadQuota } = require('../services/uploadSecurity');

// Шапку даём готовыми строками: иначе модель то теряет отправителя, то сливает его с адресатом
const HEAD = (to, from) => `Начни ровно с шапки:\n> ${to}: …\n> Адрес: …\n> ${from}: …\n> Адрес: …\n> Телефон: …\n`;
const KINDS = {
  claim: ['Претензия', `${HEAD('Кому', 'От кого')}Требование до суда. Что обещали, что нарушено, чего требуешь и до какого срока, что будет дальше (суд, расходы на ответчика). Приложения.`, 'Претензия'],
  receipt: ['Расписка в получении денег', 'Без шапки. Кто, от кого, сколько получил цифрами и прописью, наличными или переводом, когда вернёт, проценты только если о них сказано. Паспорт и адрес каждого со своей подсказкой: [паспорт займодавца], [адрес займодавца], [паспорт заёмщика], [адрес заёмщика]. Подпись получателя с расшифровкой.', 'Расписка'],
  lease: ['Договор аренды жилья', 'Без шапки. Место и дата, стороны (у каждой своя подсказка: [паспорт арендодателя], [паспорт арендатора], [адрес арендодателя], [адрес арендатора]), адрес и описание жилья, срок, плата и порядок, залог и условия возврата, кто платит коммунальные, обязанности сторон, выезд и предупреждение, акт приёма-передачи, реквизиты и подписи двух сторон.', 'Договор'],
  complaint: ['Жалоба в государственный орган', `${HEAD('Кому', 'От кого')}Кому — орган, который разбирает такие жалобы (о зарплате и увольнении — Государственная трудовая инспекция). Что случилось по датам, что нарушено, после слова ПРОШУ: — чего просишь, по пунктам. Приложения.`, 'Заявление'],
  lawsuit: ['Исковое заявление', `Начни ровно с шапки:\n> В [название суда]\n> Истец: …\n> Адрес: …\n> Телефон: …\n> Ответчик: …\n> Адрес: …\n> Цена иска: …\nДальше обстоятельства по датам, чем каждое подтверждено, нормы, после слова ПРОШУ: — требования по пунктам. Приложения: копия для ответчика, квитанция о госпошлине, доказательства.`, 'Иск'],
  other: ['Документ по просьбе человека', 'Вид документа возьми из рассказа: заявление, договор, доверенность, согласие и так далее. Построй его так, как принято для этого вида.', 'Другое'],
};

// Чужое дело и несуществующее неотличимы: 404
const loadCase = async (req, res, next) => {
  try {
    const { caseId } = req.body;
    if (!caseId) return next();
    const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(caseId);
    req.clientCase = uuid && await ClientCase.findOne({ where: { id: caseId, clientId: req.userId } });
    if (!req.clientCase) return res.status(404).json({ error: 'Дело не найдено' });
    return next();
  } catch (err) {
    return next(err);
  }
};

// POST /api/drafts — черновик документа из рассказа и/или дела
router.post('/', authenticate, authorize('client'), loadCase, checkAIRateLimit, async (req, res, next) => {
  try {
    const kind = Object.hasOwn(KINDS, req.body.kind) && KINDS[req.body.kind];
    const story = String(req.body.story || '').trim().slice(0, 8000);
    if (!kind) return res.status(400).json({ error: 'Выберите вид документа' });
    if (story.length < 20 && !req.clientCase) return res.status(400).json({ error: 'Расскажите в паре предложений, для чего документ' });
    const [name, hint] = kind;
    const materials = req.clientCase ? await caseBlocks(req.clientCase) : [];
    res.json(await legalAi.draftDocument({
      name, hint, content: [...materials, { type: 'text', text: `Составь документ: ${name}.\n${story || 'Всё нужное — в материалах дела.'}` }],
    }));
  } catch (err) {
    next(err);
  }
});

// POST /api/drafts/forms — в каком падеже имена встанут в файле: лист показывает это до скачивания (считает тот же код, что заполняет файл)
router.post('/forms', authenticate, (req, res) => {
  const { cleanValues, formsOf } = require('../services/docxTemplate');
  res.json({ forms: formsOf(String(req.body.body || '').slice(0, 60000), cleanValues(req.body.values)) });
});

// POST /api/drafts/docx — сохранить текст в «Документы» файлом Word (юристу тоже: лист из своего шаблона)
router.post('/docx', authenticate, authorize('client', 'lawyer'), loadCase, async (req, res, next) => {
  let filePath;
  try {
    // Лист присылает текст с пустыми местами и значения отдельно: так имена встают в падеж по месту
    const { cleanValues, fillText } = require('../services/docxTemplate');
    const body = fillText(String(req.body.body || '').trim(), cleanValues(req.body.values));
    if (body.length < 20 || body.length > 60000) return res.status(400).json({ error: 'Документ пустой или слишком длинный' });
    const title = String(req.body.title || '').replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Документ';
    const file = await toDocx(body);
    filePath = path.join(process.env.UPLOAD_DIR || './uploads', `${Date.now()}-${crypto.randomInt(1e9)}.docx`);
    await fs.promises.writeFile(filePath, file);
    const document = await createWithinUploadQuota({
      Model: Document, where: { userId: req.userId }, maxFiles: 100, maxBytes: 250 * 1024 * 1024,
      values: {
        userId: req.userId, clientCaseId: req.clientCase?.id || null, name: `${title}.docx`, type: 'DOCX', size: file.length,
        path: filePath, status: 'pending', category: (Object.hasOwn(KINDS, req.body.kind) && KINDS[req.body.kind][2]) || 'Другое',
      },
    });
    if (!document) throw Object.assign(new Error('Превышен лимит хранилища документов'), { status: 413 });
    filePath = null; // файл теперь принадлежит документу
    if (req.clientCase) {
      await CaseAuditEvent.create({ clientCaseId: req.clientCase.id, actorUserId: req.userId, eventType: 'document_linked', metadata: { documentId: document.id } });
      require('../services/notificationService').caseDocumentAdded(req.clientCase.id, req.user?.name, document.name);
    }
    res.status(201).json(document);
  } catch (err) {
    if (filePath) fs.promises.unlink(filePath).catch(() => {});
    next(err);
  }
});

module.exports = router;
