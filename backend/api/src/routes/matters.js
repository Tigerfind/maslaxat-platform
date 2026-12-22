const router = require('express').Router();
const fs = require('fs');
const { ClientCase, Consultation, LawyerProfile } = require('../models');
const { authenticate, authorize } = require('../middleware/auth');
const matters = require('../services/matterService');
const sheets = require('../services/sheetService');
const invites = require('../services/inviteService');
const { menu } = require('../services/menuService');
const { areaName, forecast, spent } = require('../services/costForecast');
const { sendChain } = require('../services/chainPdf');
const { checkAIRateLimit } = require('../middleware/aiLimit');
const { checkoutUrl, paymentsConfigured, testPaymentsAllowed } = require('../services/paymeCheckout');

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const missing = () => Object.assign(new Error('Не найдено'), { status: 404 });
const run = (work) => async (req, res, next) => {
  try {
    const bad = [req.params.id, req.params.entryId, req.params.deadlineId, req.query.caseId, req.query.consultationId, req.body?.consultationId, req.params.sheetId, req.params.clientId, req.body?.templateId, req.params.inviteId, req.body?.caseId || undefined].some((v) => v !== undefined && !UUID.test(v));
    if (bad || (req.params.invoiceId && !/^\d{1,9}$/.test(req.params.invoiceId))) throw missing();
    res.json(await work(req) ?? { ok: true });
  } catch (error) { next(error); }
};

// Приглашение открывают до входа: по ссылке видно, кто зовёт и на каких условиях
router.get('/invites/link/:token', run((req) => invites.preview(req.params.token)));

router.use(authenticate, authorize('client', 'lawyer'));
router.get('/menu', run((req) => menu(req.user)));
router.post('/invites', authorize('lawyer'), run((req) => invites.create(req.user, req.body)));
router.get('/invites', authorize('lawyer'), run((req) => invites.list(req.user)));
router.delete('/invites/:inviteId', authorize('lawyer'), run((req) => invites.revoke(req.user, req.params.inviteId)));
router.post('/invites/link/:token/accept', authorize('client'), run((req) => invites.accept(req.user, req.params.token, req.body.caseId)));

router.post('/ask', authorize('client'), run((req) => matters.askLead(req.user, req.body.consultationId)));
router.get('/', run((req) => matters.list(req.user, { caseId: req.query.caseId })));
router.get('/clients', authorize('lawyer'), run(async (req) => {
  const profile = await LawyerProfile.findOne({ where: { userId: req.userId }, attributes: ['price', 'durationPrices'] });
  return { clients: await matters.clients(req.userId), rate: Number(profile?.durationPrices?.['60']) || profile?.price || 0 };
}));

// Клиент смотрит своё дело; юрист получает только вилку часов по делу, из которого пришла консультация
router.get('/forecast', run(async (req) => {
  if (req.userRole === 'lawyer') {
    const consultation = await Consultation.findOne({ where: { id: req.query.consultationId || null, lawyerId: req.userId } });
    if (!consultation) throw missing();
    const linked = consultation.clientCaseId && await ClientCase.findByPk(consultation.clientCaseId);
    const plan = await forecast({ category: linked?.analysis?.category || areaName(consultation.specialization), effort: linked?.analysis?.effort });
    return { forecast: plan && { basis: plan.basis, similar: plan.similar, hoursFrom: plan.hoursFrom, hoursTo: plan.hoursTo } };
  }
  const item = await ClientCase.findOne({ where: { id: req.query.caseId || null, clientId: req.userId } });
  if (!item) throw missing();
  const [plan, before] = await Promise.all([
    forecast({ category: item.analysis?.category, effort: item.analysis?.effort }), spent({ clientId: req.userId, status: 'closed' }),
  ]);
  return { forecast: plan, before };
}));

// Листы шаблонов: юрист отправляет клиенту на заполнение, клиент возвращает готовый документ
router.get('/clients/auto-preview', authorize('lawyer'), run((req) => matters.autoPreview(req.user)));
router.post('/plans/:id/cant', authorize('client'), run((req) => matters.planCant(req.user, req.params.id, req.body.consultationId)));
router.post('/plans/:id/seen', authorize('client'), run((req) => matters.planSeen(req.user, req.params.id)));
router.get('/practice', authorize('lawyer'), run((req) => matters.practice(req.user, req.query.days)));
router.get('/clients/overview', authorize('lawyer'), run((req) => matters.clientsOverview(req.user)));
router.get('/clients/:clientId/report', authorize('lawyer'), run((req) => matters.clientReport(req.user, req.params.clientId, req.query.month)));
router.get('/clients/:clientId/report.pdf', authorize('lawyer'), async (req, res, next) => {
  try {
    if (!UUID.test(req.params.clientId)) throw missing();
    const { title, report, buffer } = await matters.reportFile(req.user, req.params.clientId, req.query.month);
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`${title} — ${report.client.name}.pdf`)}` }).send(buffer);
  } catch (err) { next(err); }
});
router.post('/clients/:clientId/report/send', authorize('lawyer'), run((req) => matters.sendReport(req.user, req.params.clientId, req.body.month)));
router.post('/clients/:clientId/remind-payment', authorize('lawyer'), run((req) => matters.remindPayment(req.user, req.params.clientId)));
router.get('/sheets', run((req) => sheets.list(req.user)));
router.post('/sheets/:sheetId/fill', authorize('client'), run((req) => sheets.fill(req.user, req.params.sheetId, req.body)));
router.post('/sheets/:sheetId/remind', authorize('lawyer'), run((req) => sheets.remind(req.user, req.params.sheetId)));
router.post('/:id/sheets', authorize('lawyer'), run((req) => sheets.send(req.user, req.params.id, req.body)));

router.post('/', authorize('lawyer'), run(async (req) => ({ id: await matters.offer(req.user, req.body) })));
router.post('/:id/accept', run((req) => matters.answer(req.user, req.params.id, true)));
router.post('/:id/decline', run((req) => matters.answer(req.user, req.params.id, false)));
router.post('/:id/share', run((req) => matters.share(req.user, req.params.id, req.body.share === true)));
router.post('/:id/nudge-case', authorize('client'), run((req) => matters.nudgeCase(req.user, req.params.id)));
router.get('/:id/case', authorize('lawyer'), run((req) => matters.sharedCase(req.user, req.params.id)));
router.post('/:id/case/board/ask', authorize('lawyer'), checkAIRateLimit, run((req) => matters.askBoard(req.user, req.params.id, req.body)));
router.put('/:id/case/board', authorize('lawyer'), run((req) => matters.saveBoard(req.user, req.params.id, req.body)));
router.get('/:id/board', authorize('lawyer'), run((req) => matters.ownBoard(req.user, req.params.id)));
router.put('/:id/board', authorize('lawyer'), run((req) => matters.saveOwnBoard(req.user, req.params.id, req.body)));
router.post('/:id/board/ask', authorize('lawyer'), checkAIRateLimit, run((req) => matters.askOwnBoard(req.user, req.params.id, req.body)));
router.post('/:id/board/import', authorize('lawyer'), run((req) => matters.importClientBoard(req.user, req.params.id)));
const pdfFrom = (req) => ({ scene: req.body?.scene, lang: req.uiLang });
router.route('/:id/board.pdf').all(authorize('lawyer')).get(ownPdf).post(ownPdf);
async function ownPdf(req, res, next) {
  try { return await sendChain(res, await matters.ownBoardPdf(req.user, req.params.id), pdfFrom(req)); } catch (err) { return next(err); }
}
router.post('/:id/case/words', authorize('lawyer'), run((req) => matters.caseWords(req.user, req.params.id, req.uiLang)));
router.route('/:id/case/chain.pdf').all(authorize('lawyer')).get(casePdf).post(casePdf);
async function casePdf(req, res, next) {
  try {
    const item = await matters.sharedCase(req.user, req.params.id);
    if (!item.analysis?.chain?.length) return res.status(404).json({ error: 'Цепочки дела ещё нет' });
    return await sendChain(res, item, pdfFrom(req));
  } catch (err) { return next(err); }
}
router.get('/:id/case/documents/:documentId', authorize('lawyer'), async (req, res, next) => {
  try {
    if (![req.params.id, req.params.documentId].every((v) => UUID.test(v))) throw missing();
    const document = await matters.sharedDocument(req.user, req.params.id, req.params.documentId);
    if (!document.path || !fs.existsSync(document.path)) throw missing();
    res.download(document.path, document.name);
  } catch (error) { next(error); }
});
router.get('/conflicts', authorize('lawyer'), run((req) => matters.conflicts(req.user, { consultationId: req.query.consultationId, name: req.query.name })));
router.post('/:id/outcome/answer', run((req) => matters.answerOutcome(req.user, req.params.id, req.body.agree === true)));
router.post('/:id/outcome', run((req) => matters.setOutcome(req.user, req.params.id, req.body)));
router.get('/deadlines', authorize('lawyer'), run((req) => matters.deadlines(req.user)));
router.post('/:id/stage', run((req) => matters.setStage(req.user, req.params.id, req.body.stage)));
router.post('/:id/deadlines', authorize('lawyer'), run((req) => matters.addDeadline(req.user, req.params.id, req.body)));
router.delete('/:id/deadlines/:deadlineId', authorize('lawyer'), run((req) => matters.removeDeadline(req.user, req.params.id, req.params.deadlineId)));
router.post('/:id/close', run((req) => matters.close(req.user, req.params.id)));
router.post('/:id/start', run((req) => matters.start(req.user, req.params.id)));
router.post('/:id/pause', run((req) => matters.pause(req.user, req.params.id, true, req.body?.at)));
router.post('/:id/resume', run((req) => matters.pause(req.user, req.params.id, false)));
router.post('/:id/stop', run((req) => matters.stop(req.user, req.params.id, req.body)));
router.post('/:id/entries', run((req) => matters.addEntry(req.user, req.params.id, req.body)));
router.post('/:id/entries/:entryId/report', authorize('lawyer'), run((req) => matters.reportEntry(req.user, req.params.id, req.params.entryId, req.body.off, req.body.reason)));
router.delete('/:id/entries/:entryId', run((req) => matters.removeEntry(req.user, req.params.id, req.params.entryId)));
router.post('/:id/limit', run((req) => matters.askLimit(req.user, req.params.id, req.body)));
router.post('/:id/limit/accept', run((req) => matters.answerLimit(req.user, req.params.id, true)));
router.post('/:id/limit/decline', run((req) => matters.answerLimit(req.user, req.params.id, false)));
router.post('/:id/invoices', run(async (req) => ({ id: await matters.bill(req.user, req.params.id) })));

router.get('/invoices/:invoiceId', run((req) => matters.getInvoice(req.user, req.params.invoiceId)));
router.post('/invoices/:invoiceId/dispute', run((req) => matters.dispute(req.user, req.params.invoiceId, req.body.reason)));
router.post('/invoices/:invoiceId/cancel', run((req) => matters.cancelInvoice(req.user, req.params.invoiceId)));
router.post('/invoices/:invoiceId/pay', run(async (req) => {
  const test = testPaymentsAllowed();
  if (!test && !paymentsConfigured()) throw Object.assign(new Error('Оплата временно недоступна'), { status: 503 });
  const payment = await matters.openPayment(req.user, req.params.invoiceId);
  if (!test) return { checkoutUrl: checkoutUrl(payment, `/invoices/${req.params.invoiceId}?back=1`) };
  await matters.settlePayment(payment.id);
  return { paid: true };
}));

module.exports = router;
