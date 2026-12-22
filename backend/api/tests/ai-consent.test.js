const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, tokenFor, makeClient } = require('./helpers');

beforeAll(resetDb);

test('согласие на ИИ: ответ и дата хранятся на сервере, отказ и отзыв тоже', async () => {
  const user = await makeClient();
  const token = tokenFor(user);
  const answer = (body) => request(app).put('/api/users/ai-consent').set('Authorization', `Bearer ${token}`).send(body);
  const me = async () => (await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).body.user;

  expect((await me()).aiConsent).toBeNull(); // ещё не спрашивали: экран входа спросит
  const yes = await answer({ agree: true, version: '2026-12-22' });
  expect(yes.status).toBe(200);
  expect(await me()).toMatchObject({ aiConsent: true, aiConsentAt: yes.body.aiConsentAt, aiConsentVersion: '2026-12-22' });

  await answer({ agree: false, version: '2026-12-22' });
  expect((await me()).aiConsent).toBe(false);

  for (const bad of [{ agree: 'да', version: '2026-12-22' }, { agree: true, version: '2025-01-01' }, {}]) expect((await answer(bad)).status).toBe(400);
  expect((await models.User.findByPk(user.id)).aiConsent).toBe(false);
  expect((await request(app).put('/api/users/ai-consent').send({ agree: true, version: '2026-12-22' })).status).toBe(401);
});
