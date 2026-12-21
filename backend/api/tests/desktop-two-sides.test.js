jest.setTimeout(60000); // первая сборка схемы в отдельной базе дольше 20 с
const request = require('supertest');
const { sequelize, models, resetDb, tokenFor, makeClient, makeLawyer } = require('./helpers');
const app = require('../src/server');
const { clientReport } = require('../src/services/matterService');

const { Consultation, TimeEntry } = models;
let client; let lawyer; let id;
const as = (user) => ({
  get: (url) => request(app).get(`/api/matters${url}`).set('Authorization', `Bearer ${tokenFor(user)}`),
  post: (url, body = {}) => request(app).post(`/api/matters${url}`).set('Authorization', `Bearer ${tokenFor(user)}`).send(body),
});

beforeEach(async () => {
  await resetDb();
  client = await makeClient();
  ({ user: lawyer } = await makeLawyer());
  const consultation = await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Аренда', specialization: 'civil', status: 'completed', price: 100000 });
  ({ id } = (await as(lawyer).post('/', { consultationId: consultation.id, title: 'Аренда склада', scope: 'Претензия', rate: 300000, hoursFrom: 2, hoursTo: 6 })).body);
  await as(client).post(`/${id}/accept`);
});
afterAll(() => sequelize.close());

// Программа на компьютере: таймер → «что сделано» → запись. Клиент видит те же минуты в деле, отчёте и счёте
test('время юриста из программы сходится у клиента: дело, отчёт, счёт', async () => {
  await as(lawyer).post(`/${id}/start`);
  await TimeEntry.update({ startedAt: new Date(Date.now() - 50 * 60000) }, { where: { matterId: id } });
  // программа вычла 12 мин отлучки и прислала 38 из 50
  expect((await as(lawyer).post(`/${id}/stop`, { note: 'Составил претензию', minutes: 38 })).status).toBe(200);
  expect((await as(lawyer).post(`/${id}/entries`, { minutes: 22, note: 'Звонок арендодателю', startedAt: new Date().toISOString() })).status).toBe(200);

  const mine = (await as(lawyer).get('/')).body[0];
  const theirs = (await as(client).get('/')).body[0];
  expect(mine.minutes).toBe(60);
  expect(theirs.minutes).toBe(mine.minutes);
  expect(theirs.unbilledMinutes).toBe(mine.unbilledMinutes);
  expect(theirs.entries.map((e) => [e.minutes, e.note])).toEqual(mine.entries.map((e) => [e.minutes, e.note]));

  const month = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 7);
  const report = await clientReport(lawyer, client.id, month, { forClient: true });
  expect(report.period.minutes).toBe(60);
  expect(report.period.amount).toBe(300000);

  expect((await as(lawyer).post(`/${id}/invoices`)).status).toBe(200);
  const invoice = (await as(client).get('/')).body[0].invoices[0];
  expect(invoice).toMatchObject({ minutes: 60, amount: report.period.amount });
});

// Найдено ночью 22.12: запись, снятая с отчёта (даже «подарок»), остаётся в карточке дела и в счёте; пропадает только из отчёта.
// Тест держит нынешнее поведение, чтобы изменение было осознанным: решает владелец.
test('снятая с отчёта запись остаётся в счёте: отчёт клиента меньше счёта', async () => {
  await as(lawyer).post(`/${id}/entries`, { minutes: 60, note: 'Претензия', startedAt: new Date().toISOString() });
  await as(lawyer).post(`/${id}/entries`, { minutes: 30, note: 'Внутренняя сверка', startedAt: new Date().toISOString() });
  const gift = (await as(lawyer).get('/')).body[0].entries.find((e) => e.minutes === 30);
  await as(lawyer).post(`/${id}/entries/${gift.id}/report`, { off: true, reason: 'gift' });

  const month = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 7);
  const report = await clientReport(lawyer, client.id, month, { forClient: true });
  await as(lawyer).post(`/${id}/invoices`);
  const invoice = (await as(client).get('/')).body[0].invoices[0];
  expect(report.period.minutes).toBe(60);
  expect(invoice.minutes).toBe(90);
  // в карточке дела у клиента «подарок» тоже виден: 90 мин — расходится только месячный отчёт и PDF
  expect((await as(client).get('/')).body[0].minutes).toBe(90);
});
