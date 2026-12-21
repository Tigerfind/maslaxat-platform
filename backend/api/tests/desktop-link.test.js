jest.setTimeout(60000); // первая сборка схемы в отдельной базе дольше 20 с
const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, makeClient, makeLawyer, tokenFor } = require('./helpers');

beforeEach(() => resetDb());

// Вход в программу через сайт: код подтверждает вошедший юрист, программа забирает вход один раз
test('desktop link: start → approve on the site → poll gives a token once', async () => {
  const start = await request(app).post('/api/auth/desktop/start').expect(200);
  expect(start.body.userCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const row = await models.DesktopLink.findOne();
  expect(row.pollHash).not.toBe(start.body.pollToken); // секрет программы в базе не лежит

  await request(app).post('/api/auth/desktop/poll').send({ pollToken: start.body.pollToken }).expect(202);

  const client = await makeClient();
  await request(app).post('/api/auth/desktop/approve').set('Authorization', `Bearer ${tokenFor(client)}`)
    .send({ code: start.body.userCode }).expect(403);

  const { user: lawyer } = await makeLawyer();
  await request(app).post('/api/auth/desktop/approve').set('Authorization', `Bearer ${tokenFor(lawyer)}`)
    .send({ code: start.body.userCode.toLowerCase() }).expect(200);
  await request(app).post('/api/auth/desktop/approve').set('Authorization', `Bearer ${tokenFor(lawyer)}`)
    .send({ code: start.body.userCode }).expect(410); // второй раз тот же код не принимается

  const got = await request(app).post('/api/auth/desktop/poll').send({ pollToken: start.body.pollToken }).expect(200);
  expect(got.body.role).toBe('lawyer');
  await request(app).get('/api/auth/me').set('Authorization', `Bearer ${got.body.token}`).expect(200);
  await request(app).post('/api/auth/desktop/poll').send({ pollToken: start.body.pollToken }).expect(410);
  await request(app).post('/api/auth/desktop/poll').send({ pollToken: 'x' }).expect(410);
});

test('desktop link: an expired code is not approved', async () => {
  const start = await request(app).post('/api/auth/desktop/start').expect(200);
  await models.DesktopLink.update({ expiresAt: new Date(Date.now() - 1000) }, { where: {} });
  const { user: lawyer } = await makeLawyer();
  await request(app).post('/api/auth/desktop/approve').set('Authorization', `Bearer ${tokenFor(lawyer)}`)
    .send({ code: start.body.userCode }).expect(410);
});
