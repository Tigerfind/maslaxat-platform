jest.mock('../src/services/linkedinOidcService', () => ({
  isEnabled: jest.fn(() => true),
  createAuthorization: jest.fn(async () => ({
    state: 'linkedin-state-test', nonce: 'nonce', codeVerifier: 'verifier',
    url: 'https://www.linkedin.com/oauth/v2/authorization?state=linkedin-state-test',
  })),
  exchangeCallback: jest.fn(async () => ({
    subject: 'linkedin-subject-1', email: 'linkedin-lawyer@test.uz', emailVerified: true,
    givenName: 'LinkedIn', familyName: 'Lawyer', picture: 'https://example.test/avatar.jpg',
  })),
}));

const request = require('supertest');
const app = require('../src/server');
const linkedin = require('../src/services/linkedinOidcService');
const store = require('../src/services/oauthTransactionStore');
const { resetDb, models, makeClient, makeLawyer, tokenFor } = require('./helpers');

beforeEach(async () => {
  await resetDb();
  store.resetForTests();
  linkedin.exchangeCallback.mockResolvedValue({
    subject: 'linkedin-subject-1', email: 'linkedin-lawyer@test.uz', emailVerified: true,
    givenName: 'LinkedIn', familyName: 'Lawyer', picture: 'https://example.test/avatar.jpg',
  });
});

async function completeFlow(agent = request(app), startPath = '/api/auth/linkedin/start', startBody = { acceptedTerms: true, legalVersion: '2026-08-13', role: 'lawyer' }) {
  const start = await agent.post(startPath).send(startBody);
  expect(start.status).toBe(200);
  const callback = await agent.get('/api/auth/linkedin/callback?code=code&state=linkedin-state-test');
  expect(callback.status).toBe(302);
  const hash = callback.headers.location.split('#')[1];
  return { ...Object.fromEntries(new URLSearchParams(hash)), binding: start.body.binding };
}

test('создаёт lawyer account и draft profile через one-use completion ticket', async () => {
  const { ticket, binding } = await completeFlow();
  const complete = await request(app).post('/api/auth/linkedin/complete').send({ ticket, binding });
  expect(complete.status).toBe(201);
  expect(complete.body.role).toBe('lawyer');
  expect(complete.body.token).toBeTruthy();
  const user = await models.User.findOne({ where: { email: 'linkedin-lawyer@test.uz' }, include: [{ model: models.LawyerProfile, as: 'profile' }] });
  expect(user.profile.verificationStatus).toBe('draft');
  expect(await models.LawyerOAuthAccount.count({ where: { userId: user.id, provider: 'linkedin' } })).toBe(1);
  expect((await request(app).post('/api/auth/linkedin/complete').send({ ticket, binding })).status).toBe(400);
});

test('знакомая почта: входит в свой аккаунт без дубля (как Google), администратор — нет', async () => {
  const { user } = await makeLawyer('linkedin-lawyer@test.uz');
  const { ticket, binding } = await completeFlow();
  const complete = await request(app).post('/api/auth/linkedin/complete').send({ ticket, binding });
  expect(complete.status).toBe(201);
  expect(complete.body.user.id).toBe(user.id);
  expect(await models.User.count({ where: { email: 'linkedin-lawyer@test.uz' } })).toBe(1);
  expect(await models.LawyerOAuthAccount.count({ where: { userId: user.id, provider: 'linkedin' } })).toBe(1);
  // второй вход — по самой привязке
  const again = await completeFlow();
  expect((await request(app).post('/api/auth/linkedin/complete').send(again)).body.user.id).toBe(user.id);

  const { makeAdmin } = require('./helpers');
  await makeAdmin('linkedin-admin@test.uz');
  linkedin.exchangeCallback.mockResolvedValue({ subject: 'admin-sub', email: 'linkedin-admin@test.uz', emailVerified: true, givenName: 'A', familyName: 'B', picture: null });
  const admin = await completeFlow();
  expect((await request(app).post('/api/auth/linkedin/complete').send(admin)).status).toBe(409);
});

test('authenticated lawyer может привязать LinkedIn', async () => {
  const { user } = await makeLawyer('existing-linkedin@test.uz');
  linkedin.exchangeCallback.mockResolvedValueOnce({
    subject: 'linked-existing-subject', email: user.email, emailVerified: true,
    givenName: 'Existing', familyName: 'Lawyer', picture: null,
  });
  const agent = request(app);
  const start = await agent.post('/api/auth/linkedin/link/start').set('Authorization', `Bearer ${tokenFor(user)}`).send({});
  const callback = await agent.get('/api/auth/linkedin/callback?code=code&state=linkedin-state-test');
  const params = Object.fromEntries(new URLSearchParams(callback.headers.location.split('#')[1]));
  const complete = await agent.post('/api/auth/linkedin/link/complete').set('Authorization', `Bearer ${tokenFor(user)}`).send({ ticket: params.ticket, binding: start.body.binding });
  expect(complete.status).toBe(200);
  expect(await models.LawyerOAuthAccount.count({ where: { userId: user.id } })).toBe(1);
});

test('клиент не может начать или завершить LinkedIn linking юриста', async () => {
  const client = await makeClient('linkedin-client-denied@test.uz');
  const auth = `Bearer ${tokenFor(client)}`;
  expect((await request(app).post('/api/auth/linkedin/link/start').set('Authorization', auth)).status).toBe(403);
  expect((await request(app).post('/api/auth/linkedin/link/complete').set('Authorization', auth).send({ ticket: 'x' })).status).toBe(403);
});

test('отмена OAuth возвращает безопасный redirect без provider tokens', async () => {
  const response = await request(app).get('/api/auth/linkedin/callback?error=access_denied');
  expect(response.status).toBe(302);
  expect(response.headers.location).toMatch(/\/oauth\/linkedin#error=cancelled$/);
  expect(response.headers.location).not.toContain('access_denied');
});

test('чужая вкладка с тем же ticket войти не может', async () => {
  for (const binding of [undefined, 'чужая']) {
    const { ticket } = await completeFlow();
    expect((await request(app).post('/api/auth/linkedin/complete').send({ ticket, binding })).status).toBe(400);
  }
  expect(await models.User.count({ where: { email: 'linkedin-lawyer@test.uz' } })).toBe(0);
});

test('клиент тоже входит через LinkedIn: аккаунт клиента без профиля юриста, фото из LinkedIn', async () => {
  const axios = require('axios');
  const get = jest.spyOn(axios, 'get').mockResolvedValue({ data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2]) });
  process.env.UPLOAD_DIR = require('os').tmpdir();
  linkedin.exchangeCallback.mockResolvedValue({
    subject: 'linkedin-subject-1', email: 'linkedin-lawyer@test.uz', emailVerified: true,
    givenName: 'Анна', familyName: 'К', picture: 'https://media.licdn.com/dms/image/x?e=1&t=y',
  });
  const { ticket, binding } = await completeFlow(request(app), '/api/auth/linkedin/start', { acceptedTerms: true, legalVersion: '2026-08-13', role: 'client' });
  const complete = await request(app).post('/api/auth/linkedin/complete').send({ ticket, binding });
  expect(complete.status).toBe(201);
  expect(complete.body.role).toBe('client');
  const user = await models.User.findOne({ where: { email: 'linkedin-lawyer@test.uz' } });
  expect(user.avatar).toMatch(/^\/uploads\/avatar-li-\d+-[0-9a-f]+\.jpg$/);
  expect(require('fs').readFileSync(require('path').join(process.env.UPLOAD_DIR, user.avatar.slice(9)))[0]).toBe(0xff);
  expect(await models.LawyerProfile.count({ where: { userId: user.id } })).toBe(0);
  // повторный вход: тот же аккаунт, фото не затирается
  await user.update({ avatar: 'https://example.test/mine.jpg' });
  const again = await completeFlow(request(app), '/api/auth/linkedin/start', { acceptedTerms: true, legalVersion: '2026-08-13', role: 'client' });
  expect((await request(app).post('/api/auth/linkedin/complete').send(again)).body.role).toBe('client');
  expect((await user.reload()).avatar).toBe('https://example.test/mine.jpg');
  get.mockRestore();
});

test('фото не с серверов LinkedIn не скачиваем', async () => {
  const get = jest.spyOn(require('axios'), 'get');
  const { ticket, binding } = await completeFlow();
  await request(app).post('/api/auth/linkedin/complete').send({ ticket, binding });
  expect(get).not.toHaveBeenCalled();
  expect((await models.User.findOne({ where: { email: 'linkedin-lawyer@test.uz' } })).avatar).toBeNull();
  get.mockRestore();
});

test('привязка LinkedIn берёт фото, только если своего нет', async () => {
  const fs = require('fs'); const path = require('path');
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);
  const get = jest.spyOn(require('axios'), 'get').mockResolvedValue({ data: jpeg });
  const link = async (user, subject) => {
    linkedin.exchangeCallback.mockResolvedValueOnce({ subject, email: user.email, emailVerified: true, givenName: 'A', familyName: 'B', picture: 'https://media.licdn.com/dms/image/x.jpg' });
    const auth = `Bearer ${tokenFor(user)}`;
    const start = await request(app).post('/api/auth/linkedin/link/start').set('Authorization', auth).send({});
    const callback = await request(app).get('/api/auth/linkedin/callback?code=code&state=linkedin-state-test');
    const { ticket } = Object.fromEntries(new URLSearchParams(callback.headers.location.split('#')[1]));
    return request(app).post('/api/auth/linkedin/link/complete').set('Authorization', auth).send({ ticket, binding: start.body.binding });
  };
  try {
    const { user: bare } = await makeLawyer('li-photo-bare@test.uz');
    await bare.update({ avatar: null });
    const done = await link(bare, 'li-photo-1');
    expect(done.status).toBe(200);
    expect(done.body.avatar).toMatch(/^\/uploads\/avatar-li-.+\.jpg$/);
    expect((await models.User.findByPk(bare.id)).avatar).toBe(done.body.avatar);
    fs.rmSync(path.join(process.env.UPLOAD_DIR || './uploads', path.basename(done.body.avatar)), { force: true });

    const { user: own } = await makeLawyer('li-photo-own@test.uz');
    await own.update({ avatar: '/uploads/mine.jpg' });
    expect((await link(own, 'li-photo-2')).body.avatar).toBe('/uploads/mine.jpg');
  } finally { get.mockRestore(); }
});
