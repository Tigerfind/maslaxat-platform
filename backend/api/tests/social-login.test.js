process.env.GOOGLE_CLIENT_ID = 'our-google-client';
process.env.TELEGRAM_BOT_TOKEN = '123456:secret-part';
process.env.APPLE_SERVICE_ID = 'com.emaslaxat.web';
jest.mock('axios');

const crypto = require('crypto');
const axios = require('axios');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, makeClient } = require('./helpers');

const LEGAL = { acceptedTerms: true, legalVersion: '2026-08-13' };
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };

let info; let profile;
beforeEach(async () => {
  await resetDb();
  info = { aud: 'our-google-client', sub: 'g-1', email: 'Person@Gmail.com', email_verified: 'true', expires_in: '3000' };
  profile = { sub: 'g-1', name: 'Person', picture: 'https://example.test/a.jpg' };
  axios.get.mockImplementation(async (url) => {
    if (url.includes('tokeninfo')) return { data: info };
    if (url.includes('userinfo')) return { data: profile };
    if (url === 'https://appleid.apple.com/auth/keys') return { data: { keys: [jwk] } };
    throw new Error(`unexpected ${url}`);
  });
});

const NONCE = 'n'.repeat(32);
const google = (body = {}) => request(app).post('/api/auth/google').send({ accessToken: 'at', ...LEGAL, ...body });
const appleToken = (claims = {}, opts = {}, key = privateKey) => jwt.sign(
  { sub: 'a-1', email: 'apple@test.uz', email_verified: 'true', nonce: crypto.createHash('sha256').update(NONCE).digest('hex'), ...claims }, key,
  { algorithm: 'RS256', keyid: 'k1', issuer: 'https://appleid.apple.com', audience: 'com.emaslaxat.web', expiresIn: '10m', ...opts },
);
const apple = (idToken, body = {}) => request(app).post('/api/auth/apple').send({ idToken, nonce: NONCE, ...LEGAL, ...body });

test('config отдаёт номер бота без токена, Apple и выключенный телефон', async () => {
  const res = await request(app).get('/api/auth/social/config');
  expect(res.body.telegram.botId).toBe('123456');
  expect(res.body.apple).toEqual({ enabled: true, serviceId: 'com.emaslaxat.web' });
  expect(res.body.phone).toEqual({ enabled: false });
  expect(res.text).not.toContain('secret-part');
});

test('Google access token создаёт клиента и второй раз находит его же', async () => {
  const first = await google();
  expect(first.status).toBe(200);
  expect(first.body.user.email).toBe('person@gmail.com');
  expect((await google()).body.user.id).toBe(first.body.user.id);
});

test.each([
  ['чужое приложение', () => { info.aud = 'other-app'; }],
  ['почта не подтверждена', () => { info.email_verified = 'false'; }],
  ['токен истёк', () => { info.expires_in = '0'; }],
  ['профиль другого человека', () => { profile.sub = 'g-2'; }],
])('Google отклоняет: %s', async (_name, spoil) => {
  spoil();
  expect((await google()).status).toBe(401);
  expect(await models.User.count()).toBe(0);
});

test('без согласия с условиями аккаунт не создаётся', async () => {
  expect((await google({ acceptedTerms: false })).status).toBe(400);
  expect((await apple(appleToken(), { acceptedTerms: false })).status).toBe(400);
  expect(await models.User.count()).toBe(0);
});

test('чужой неподтверждённый аккаунт на эту почту теряет прежний пароль, подтверждённый сохраняет', async () => {
  const squatter = await makeClient('person@gmail.com', { isVerified: false });
  expect((await google()).body.user.id).toBe(squatter.id);
  await squatter.reload();
  expect(await squatter.comparePassword('passw0rd')).toBe(false);
  expect(squatter.isVerified).toBe(true);

  const owner = await makeClient('apple@test.uz');
  expect((await apple(appleToken())).body.user.id).toBe(owner.id);
  await owner.reload();
  expect(await owner.comparePassword('passw0rd')).toBe(true);
});

test('Apple берёт имя из первого входа, дальше узнаёт по sub без почты', async () => {
  const first = await apple(appleToken(), { user: { name: { firstName: 'Анна', lastName: 'К' }, email: 'evil@test.uz' } });
  expect(first.status).toBe(200);
  expect(first.body.user).toMatchObject({ name: 'Анна К', email: 'apple@test.uz' });
  const again = await apple(appleToken({ email: undefined, email_verified: undefined }));
  expect(again.body.user.id).toBe(first.body.user.id);
});

test.each([
  ['чужой aud', () => appleToken({}, { audience: 'other' })],
  ['чужой iss', () => appleToken({}, { issuer: 'https://evil.test' })],
  ['истёк', () => appleToken({}, { expiresIn: -10 })],
  ['чужая подпись', () => appleToken({}, {}, stranger)],
  ['HS256 вместо RS256', () => jwt.sign({ sub: 'a-1' }, 'x', { algorithm: 'HS256', keyid: 'k1', issuer: 'https://appleid.apple.com', audience: 'com.emaslaxat.web' })],
  ['неизвестный ключ', () => appleToken({}, { keyid: 'k2' })],
  ['чужой nonce', () => appleToken({ nonce: 'other' })],
  ['не строка', () => ({ a: 1 })],
])('Apple отклоняет: %s', async (_name, make) => {
  expect((await apple(make())).status).toBe(401);
  expect(await models.User.count()).toBe(0);
});

test('два одинаковых запроса сразу дают один аккаунт', async () => {
  for (const enter of [google, telegram]) {
    const both = await Promise.all([enter(), enter()]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
  }
  expect(await models.User.count()).toBe(2);
});

test('администратор по почте не привязывается, 2FA остаётся обязательной', async () => {
  const user = await makeClient('person@gmail.com', { role: 'admin' });
  expect((await google()).status).toBe(403);
  await user.update({ role: 'client', twoFactorEnabled: true });
  const res = await google();
  expect(res.body.twoFactorRequired).toBe(true);
  expect(res.body.token).toBeUndefined();
});

const telegram = (body = {}) => {
  const fields = { id: 77, first_name: 'Тимур', auth_date: Math.floor(Date.now() / 1000) };
  const check = Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n');
  const hash = crypto.createHmac('sha256', crypto.createHash('sha256').update('123456:secret-part').digest()).update(check).digest('hex');
  return request(app).post('/api/auth/telegram').send({ ...fields, hash, ...LEGAL, ...body });
};

test.each([['Google', google], ['Apple', (body) => apple(appleToken(), body)], ['Telegram', telegram]])('%s заводит юриста с черновиком анкеты, вне каталога', async (_name, enter) => {
  const res = await enter({ role: 'lawyer' });
  expect(res.status).toBe(200);
  expect(res.body.role).toBe('lawyer');
  const profile = await models.LawyerProfile.findOne({ where: { userId: res.body.user.id } });
  expect(profile).toMatchObject({ verificationStatus: 'draft', isAvailable: false });
  const again = await enter({ role: 'client' });
  expect(again.body).toMatchObject({ role: 'lawyer', user: { id: res.body.user.id } });
});

test('роль администратора через соц-вход получить нельзя', async () => {
  expect((await google({ role: 'admin' })).body.role).toBe('client');
});

test('приложение iPhone входит через Apple токеном с bundle ID вместо Service ID', async () => {
  const res = await apple(appleToken({}, { audience: 'com.emaslaxat.app' }));
  expect(res.status).toBe(200);
  expect(res.body.user.email).toBe('apple@test.uz');
});

test('неподтверждённая почта Apple не открывает чужой аккаунт', async () => {
  await makeClient('apple@test.uz');
  expect((await apple(appleToken({ email_verified: 'false' }))).status).toBe(400);
});

test('приложение: код из системного браузера одноразовый, без verifier этой попытки не входит, та же почта — тот же аккаунт', async () => {
  const site = await google(); // сначала вход на сайте
  const verifier = crypto.randomBytes(32).toString('hex');
  const challenge = crypto.createHash('sha256').update(verifier).digest('hex');
  const getCode = () => request(app).post('/api/auth/google/app-code').send({ accessToken: 'at', challenge });
  expect((await request(app).post('/api/auth/google/app-code').send({ accessToken: 'at', challenge: 'x' })).status).toBe(400);
  const { body: { code } } = await getCode();
  expect(code).toMatch(/^[\w-]{43}$/);
  const enter = (body) => request(app).post('/api/auth/google').send({ ...LEGAL, ...body });
  expect((await enter({ appCode: code, verifier: 'чужой' })).status).toBe(400); // перехваченный код без verifier
  const { body: { code: code2 } } = await getCode();
  const ok = await enter({ appCode: code2, verifier });
  expect(ok.status).toBe(200);
  expect(ok.body.user.id).toBe(site.body.user.id);
  expect((await enter({ appCode: code2, verifier })).status).toBe(400); // второй раз тот же код не работает
  expect(await models.User.count()).toBe(1);
});
