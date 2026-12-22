// Находки рецензии стенда 20.12.2026: каждая проверка сначала падала на коде до правки
const request = require('supertest');
const { sequelize, models, resetDb, tokenFor, makeClient, makeLawyer } = require('./helpers');
const app = require('../src/server');
const { aiDay } = require('../src/middleware/aiLimit');

const { Consultation, ClientCase, CaseAuditEvent, Matter, MatterInvite, Invoice, Payment, CallTranscript } = models;
let client; let lawyer; let lp;
const call = (user, method, url, body) => request(app)[method](`/api${url}`).set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
const later = (days) => new Date(Date.now() + days * 86400000);

beforeEach(async () => {
  await resetDb();
  client = await makeClient();
  ({ user: lawyer, lp } = await makeLawyer());
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => sequelize.close());

const matterWithThread = async () => {
  const c = await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Не платят', status: 'completed', price: 100000 });
  const { id } = (await call(lawyer, 'post', '/matters', { consultationId: c.id, title: 'Взыскание', scope: '', rate: 200000, hoursFrom: 1, hoursTo: 4 })).body;
  await call(client, 'post', `/matters/${id}/accept`);
  return id;
};

test('брошенная оплата Click не запирает счёт навсегда, свежая — запирает', async () => {
  const matterId = await matterWithThread();
  const invoice = await Invoice.create({ matterId, minutes: 60, rate: 200000, amount: 200000, lines: [], status: 'sent' });
  const payment = await Payment.create({ invoiceId: invoice.id, userId: client.id, amount: 200000, provider: 'click', status: 'pending', transactionId: '501', providerResponse: { prepareId: 7, createTime: Date.now() } });
  expect((await call(lawyer, 'post', `/matters/invoices/${invoice.id}/cancel`)).status).toBe(409);
  await payment.update({ providerResponse: { prepareId: 7, createTime: Date.now() - 61 * 60000 } });
  expect((await call(lawyer, 'post', `/matters/invoices/${invoice.id}/cancel`)).status).toBe(200);
  expect((await payment.reload()).status).toBe('failed');
});

test('сбой при заведении дела не оставляет встречу принятой втихую: повтор доводит до конца', async () => {
  const c = await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Вернуть залог', status: 'pending', price: 100000 });
  jest.spyOn(CaseAuditEvent, 'create').mockRejectedValueOnce(new Error('база моргнула'));
  expect((await call(lawyer, 'post', `/lawyer/consultation-requests/${c.id}/accept`, {})).status).toBe(500);
  expect((await c.reload()).status).toBe('pending');
  expect(await ClientCase.count()).toBe(0);
  expect((await call(lawyer, 'post', `/lawyer/consultation-requests/${c.id}/accept`, {})).status).toBe(200);
  expect((await c.reload()).clientCaseId).toBeTruthy();
});

test('переписка по делу не считается консультацией в показателях', async () => {
  await matterWithThread();
  expect((await call(client, 'get', '/dashboard/client/stats')).body).toMatchObject({ activeConsultations: 0, completedConsultations: 1 });
  const stats = (await call(lawyer, 'get', '/dashboard/lawyer/stats')).body;
  expect(stats.activeConsultations ?? stats.active).toBe(0);
});

test('без подключённой оплаты платная запись отказывает сразу и не занимает время', async () => {
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  process.env.BOOKING_ENABLED = '1'; // запись открыта вручную, а Click нет — проверяем, что платная бронь всё равно не проходит
  try {
    const res = await call(client, 'post', `/lawyers/${lawyer.id}/book`, { acceptedTerms: true, legalVersion: '2026-08-13', consultationType: 'chat', problems: [{ text: 'Вопрос' }], duration: 60 });
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/Оплата/);
  } finally { process.env.NODE_ENV = env; delete process.env.BOOKING_ENABLED; }
  expect(await Consultation.count()).toBe(0);
});

test('приглашение заблокированного юриста не принимается', async () => {
  const invite = await MatterInvite.create({ token: 't'.repeat(24), lawyerId: lawyer.id, clientName: 'Али', title: 'Спор', rate: 200000, hoursFrom: 1, hoursTo: 2, expiresAt: later(1) });
  await lawyer.update({ isActive: false });
  expect((await call(client, 'post', `/matters/invites/link/${invite.token}/accept`, {})).status).toBe(410);
  expect(await Matter.count()).toBe(0);
});

test('дневной счёт вопросов ИИ начинается в полночь по Ташкенту, а не в пять утра', () => {
  expect(aiDay(new Date('2026-12-20T18:59:00Z'))).toBe('2026-12-20');
  expect(aiDay(new Date('2026-12-20T19:01:00Z'))).toBe('2026-12-21');
});

test('юрист получает свой часовой пояс вместе со встречами дня', async () => {
  await lp.update({ timezone: 'Asia/Samarkand' });
  expect((await call(lawyer, 'get', '/matters/deadlines')).body.timezone).toBe('Asia/Samarkand');
});

test('оба одновременно просят запись разговора — вторая просьба не падает ошибкой сервера', async () => {
  process.env.STT_URL = 'http://127.0.0.1:9'; process.env.STT_KEY = 'x';
  try {
    const c = await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'q', status: 'in_progress', price: 1, callStartedAt: new Date() });
    const both = await Promise.all([client, lawyer].map((u) => call(u, 'post', `/consultations/${c.id}/transcript/ask`, {})));
    expect(both.map((r) => r.status).every((s) => s < 500)).toBe(true);
    expect(await CallTranscript.count()).toBe(1);
  } finally { delete process.env.STT_URL; delete process.env.STT_KEY; }
});

test('доплата за продление: экран и начисление берут одну сумму; сменилась ставка — просим согласие заново', async () => {
  await lp.update({ price: 300000 });
  // встреча бесплатная: раньше экран считал доплату от её цены и молчал, а начислялась ставка юриста
  const start = new Date(Date.now() - 10 * 60000);
  const c = await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, type: 'video', meetingProvider: 'webrtc', question: 'q', status: 'in_progress', price: 0, isFree: true, duration: 60, callStartedAt: start, scheduledStartAt: start, scheduledEndAt: new Date(start.getTime() + 3600000), scheduleTimezone: 'Asia/Tashkent' });
  const { extensionAmount } = (await call(client, 'get', `/video/consultation/${c.id}`)).body;
  expect(extensionAmount).toBe(150000);
  await lp.update({ price: 400000 });
  const changed = await call(client, 'post', `/video/consultation/${c.id}/extend`, { minutes: 30, amount: extensionAmount });
  expect([changed.status, changed.body.extensionAmount]).toEqual([409, 200000]);
  expect(await Payment.count()).toBe(0);
  expect((await call(client, 'post', `/video/consultation/${c.id}/extend`, { minutes: 30, amount: 200000 })).body.addAmount).toBe(200000);
  expect(Number((await Payment.findOne()).amount)).toBe(200000);
});

test('список дел не делает по запросу на каждое дело; отметка «юрист смотрел» верна и после повторного открытия', async () => {
  const matters = require('../src/services/matterService');
  const shared = async (seenDaysAgo) => {
    const box = await ClientCase.create({ clientId: client.id, title: 'Дело', status: 'in_progress' });
    await Matter.create({ clientId: client.id, lawyerId: lawyer.id, clientCaseId: box.id, title: 'Дело', scope: '', rate: 200000, hoursFrom: 1, hoursTo: 2, status: 'active', caseSharedAt: later(-3) });
    if (seenDaysAgo) await CaseAuditEvent.create({ clientCaseId: box.id, actorUserId: lawyer.id, eventType: 'case_viewed_by_lawyer', createdAt: later(-seenDaysAgo) });
    return box.id;
  };
  const queries = async () => { let n = 0; sequelize.options.logging = () => { n += 1; }; const rows = await matters.list(lawyer); sequelize.options.logging = false; return { n, rows }; };
  const before = await shared(5); // смотрел до того, как открыли снова: не считается
  const { n: one } = await queries();
  const after = await shared(1);
  for (let i = 0; i < 4; i += 1) await shared();
  const { n: six, rows } = await queries();
  expect(six).toBe(one);
  const waits = Object.fromEntries(rows.map((m) => [m.caseId, Boolean(m.caseWaitingSince)]));
  expect([waits[before], waits[after]]).toEqual([true, false]);
});

test('без подключённой оплаты бесплатная первая и запись по подписке проходят, платная отвечает 503', async () => {
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  process.env.BOOKING_ENABLED = '1'; // запись открыта вручную, а Click нет — проверяем, что платная бронь всё равно не проходит
  const book = (how) => call(client, 'post', `/lawyers/${lawyer.id}/book`, { acceptedTerms: true, legalVersion: '2026-08-13', consultationType: 'chat', problems: [{ text: 'Вопрос' }], duration: 60, ...how });
  const free = ({ status, body }) => [status, body.requiresPayment, body.consultation?.isFree, body.consultation?.freeSource];
  try {
    expect(free(await book({ useFreePromo: true }))).toEqual([201, false, true, 'loyalty']);
    expect((await book({ useFreePromo: true })).status).toBe(503); // право уже потрачено
    await models.Subscription.create({ userId: client.id, plan: 'basic', expiresAt: later(20) });
    expect(free(await book({ useSubscriptionFree: true }))).toEqual([201, false, true, 'subscription']);
    expect((await book({ useSubscriptionFree: true })).status).toBe(503); // в «Базовом» одна в месяц
    expect((await book({})).status).toBe(503);
  } finally { process.env.NODE_ENV = env; delete process.env.BOOKING_ENABLED; }
  expect(await Consultation.count()).toBe(2);
});
