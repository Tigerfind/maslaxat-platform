const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/server');
const { initSignaling } = require('../src/socket/signaling');
const { setIO, getIO } = require('../src/socket/io');
const { hashOf } = require('../src/services/accessToken');
const { resetDb, models, tokenFor, makeClient } = require('./helpers');

const { RevokedToken, DeviceToken } = models;
let client;
beforeAll(async () => { await resetDb(); client = await makeClient('out@test.uz'); });

const login = async () => (await request(app).post('/api/auth/login').send({ email: 'out@test.uz', password: 'passw0rd' })).body.token;
const me = async (token) => (await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status;
const out = (token, body) => request(app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`).send(body);

test('«Выйти» закрывает этот вход, другое устройство остаётся', async () => {
  const [phone, laptop] = [await login(), await login()]; // в одну секунду: раньше токены совпадали
  expect(phone).not.toBe(laptop);
  expect(await me(phone)).toBe(200);
  expect((await out(phone)).status).toBe(200);
  expect(await me(phone)).toBe(401);
  expect(await me(laptop)).toBe(200);
  const row = await RevokedToken.findByPk(hashOf(phone));
  expect(+row.expiresAt).toBe(jwt.decode(phone).exp * 1000);
});

test('повторный выход и негодный токен — не ошибка; старый токен без jti тоже закрывается', async () => {
  const token = await login();
  expect((await Promise.all([out(token), out(token)])).map((r) => r.status)).toEqual([200, 200]);
  expect((await out('мусор'.length)).status).toBe(200);
  expect((await request(app).post('/api/auth/logout')).status).toBe(200);
  const old = tokenFor(client);
  await out(old);
  expect(await me(old)).toBe(401);
});

test('выход снимает звонки только со своего телефона и чистит просроченные записи', async () => {
  const other = await makeClient('out2@test.uz');
  await DeviceToken.bulkCreate([{ userId: client.id, token: 'mine', kind: 'ios' }, { userId: other.id, token: 'theirs', kind: 'ios' }]);
  await RevokedToken.create({ tokenHash: 'x', expiresAt: new Date(Date.now() - 1000) });
  await out(await login(), { devices: ['mine', 'theirs', { bad: 1 }] });
  expect((await DeviceToken.findAll()).map((d) => d.token)).toEqual(['theirs']);
  expect(await RevokedToken.findByPk('x')).toBeNull();
});

test('сокет: открытое соединение рвётся, с закрытым входом новое не открыть', async () => {
  const token = await login();
  let guard;
  initSignaling({ use: (fn) => { guard = fn; }, on() {} });
  const connect = () => new Promise((done) => { guard({ handshake: { auth: { token } }, data: {} }, done); });
  expect(await connect()).toBeUndefined();
  const before = getIO();
  const cut = jest.fn();
  setIO({ in: (room) => ({ disconnectSockets: () => cut(room) }) });
  await out(token);
  setIO(before);
  expect(cut.mock.calls).toEqual([[`session:${hashOf(token)}`]]);
  expect((await connect()).message).toBe('Session expired');
});

// последним: закрывает вход с этого адреса до конца файла
test('чужие неверные пароли с того же адреса не мешают выйти', async () => {
  const token = await login();
  const wrong = () => request(app).post('/api/auth/login').send({ email: 'nobody@test.uz', password: 'wrong' });
  let last;
  for (let i = 0; i < 21; i += 1) last = (await wrong()).status;
  expect(last).toBe(429);
  expect((await out(token)).status).toBe(200);
  expect(await RevokedToken.findByPk(hashOf(token))).not.toBeNull();
});
