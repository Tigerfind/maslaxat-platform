const request = require('supertest');
const app = require('../src/server');
const { resetDb, models } = require('./helpers');
const { seed, CLIENT_EMAIL, LAWYER_EMAIL } = require('../src/scripts/seedReviewAccounts');

beforeAll(async () => { await resetDb(); });
const login = (email, password) => request(app).post('/api/auth/login').send({ email, password });

test('учебные кабинеты: вход почтой и паролем без кода, дело наполнено, юриста нет в каталоге, повтор не дублирует', async () => {
  const pw = { client: 'client-review-pass-1', lawyer: 'lawyer-review-pass-1' };
  expect((await seed(models, pw)).created).toBe(true);
  for (const [email, password] of [[CLIENT_EMAIL, pw.client], [LAWYER_EMAIL, pw.lawyer]]) {
    const res = await login(email, password);
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.twoFactorRequired).toBeFalsy();
  }
  const client = await models.User.findOne({ where: { email: CLIENT_EMAIL } });
  const legalCase = await models.ClientCase.findOne({ where: { clientId: client.id } });
  expect(await models.CaseDeadline.count({ where: { clientCaseId: legalCase.id } })).toBe(2);
  expect(await models.Matter.count({ where: { clientCaseId: legalCase.id, status: 'active' } })).toBe(1);
  expect(await models.Message.count()).toBe(4);
  expect(await models.Invoice.count()).toBe(1);
  const catalog = await request(app).get('/api/lawyers');
  expect(JSON.stringify(catalog.body)).not.toContain('Бахтиёр');

  const next = { client: 'client-review-pass-2', lawyer: 'lawyer-review-pass-2' };
  expect((await seed(models, next)).created).toBe(false);
  expect(await models.ClientCase.count({ where: { clientId: client.id } })).toBe(1);
  expect((await login(CLIENT_EMAIL, pw.client)).status).toBe(401);
  expect((await login(CLIENT_EMAIL, next.client)).status).toBe(200);
});
