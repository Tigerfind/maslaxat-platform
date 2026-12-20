const http2 = require('http2');
const { generateKeyPairSync } = require('crypto');
const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, tokenFor, makeClient, makeLawyer } = require('./helpers');
const { initSignaling } = require('../src/socket/signaling');
const phoneService = require('../src/services/phoneService');

const VOIP = 'a'.repeat(64), GONE = 'b'.repeat(64), PLAIN = 'c'.repeat(64);
let apple, client, seen;
const post = (body, user = client) => request(app).post('/api/push/device').set('Authorization', `Bearer ${tokenFor(user)}`).send(body);

beforeAll(async () => {
  await resetDb();
  client = await makeClient('phone@test.uz');
  apple = http2.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      seen.push({ token: req.url.split('/').pop(), type: req.headers['apns-push-type'], topic: req.headers['apns-topic'], body: JSON.parse(body) });
      res.writeHead(req.url.endsWith(GONE) ? 410 : 200); res.end();
    });
  });
  await new Promise((r) => { apple.listen(0, '127.0.0.1', r); });
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  Object.assign(process.env, { APNS_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }), APNS_KEY_ID: 'K', APNS_TEAM_ID: 'T', APNS_HOST: `http://127.0.0.1:${apple.address().port}` });
});
beforeEach(() => { seen = []; });
afterAll(() => { apple.close(); ['APNS_KEY', 'APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_HOST'].forEach((k) => delete process.env[k]); });

test('мусор вместо телефона не сохраняется', async () => {
  expect((await post({ token: '../x', kind: 'ios' })).status).toBe(400);
  expect((await post({ token: VOIP, kind: 'windows' })).status).toBe(400);
});

test('звонок идёт только на звонковый токен, удалённое приложение забываем, отвечавший телефон не трогаем', async () => {
  for (const [token, kind] of [[VOIP, 'ios_voip'], [GONE, 'ios_voip'], [PLAIN, 'ios']]) expect((await post({ token, kind })).status).toBe(200);
  expect(await phoneService.ring(client.id, { consultationId: 'c1', callerName: 'Иван', callerRole: 'lawyer', startsAt: null, type: 'video', callerAvatar: '/uploads/a.png' })).toBe(1);
  expect(seen.map((s) => s.token).sort()).toEqual([VOIP, GONE]);
  expect(seen[0]).toMatchObject({ type: 'voip', topic: 'uz.emaslaxat.app.voip', body: { kind: 'call', call_id: 'c1', caller_name: 'Иван', caller_role: 'lawyer', call_type: 'video' } });
  expect(seen[0].body).toMatchObject({ starts_at: '', caller_avatar: '' }); // Google принимает только строки; без полного адреса фото нет
  expect(await models.DeviceToken.count({ where: { token: GONE } })).toBe(0);
  seen = [];
  await phoneService.hush(client.id, 'c1', VOIP);
  expect(seen).toEqual([]);
  await phoneService.notify(client.id, { title: 'Сообщение', body: 'Текст', metadata: { url: '/cases' } });
  expect(seen).toEqual([expect.objectContaining({ token: PLAIN, type: 'alert', body: { aps: { alert: { title: 'Сообщение', body: 'Текст' }, sound: 'default' }, url: '/cases' } })]);
});

test('на том же телефоне вошёл другой человек — звонит уже ему; выход снимает телефон', async () => {
  const other = await makeClient('phone2@test.uz');
  await post({ token: VOIP, kind: 'ios_voip' }, other);
  expect(await phoneService.ring(client.id, { consultationId: 'c2' })).toBe(0);
  const drop = (user) => request(app).delete('/api/push/device').set('Authorization', `Bearer ${tokenFor(user)}`).send({ tokens: [VOIP] });
  await drop(client); // чужой телефон снять нельзя
  expect(await phoneService.ring(other.id, { consultationId: 'c2' })).toBe(1);
  await drop(other);
  expect(await phoneService.ring(other.id, { consultationId: 'c2' })).toBe(0);
  await post({ token: VOIP, kind: 'ios_voip' }, other);
  await other.update({ name: 'Имя' });
  expect(await phoneService.ring(other.id, { consultationId: 'c2' })).toBe(1);
  await other.update({ passwordChangedAt: new Date() }); // сменил пароль — прежние телефоны молчат
  expect(await phoneService.ring(other.id, { consultationId: 'c2' })).toBe(0);
});

test('приложение закрыто: телефон звонит, чужой ключ молчит, «Отклонить» с экрана доходит до звонящего', async () => {
  const { user: lawyer } = await makeLawyer('phone-l@test.uz');
  await post({ token: VOIP, kind: 'ios_voip' });
  const now = Date.now();
  const consultation = await models.Consultation.create({
    clientId: client.id, lawyerId: lawyer.id, type: 'video', meetingProvider: 'webrtc', status: 'accepted', question: 'q',
    scheduledStartAt: new Date(now), scheduledEndAt: new Date(now + 30 * 60e3),
  });
  const told = [], handlers = {};
  let connect;
  initSignaling({
    use() {}, on: (event, fn) => { if (event === 'connection') connect = fn; }, emit() {},
    to: (room) => ({ emit: (event, data) => told.push([room, event, data]) }),
    in: () => ({ fetchSockets: async () => [] }), // ни одного открытого окна
  });
  const socket = { id: 's1', userId: lawyer.id, userName: 'Иван', userRole: 'lawyer', data: { userId: lawyer.id, role: 'lawyer' }, join() {}, emit: jest.fn(), to: () => ({ emit() {} }), on: (event, fn) => { handlers[event] = fn; } };
  connect(socket);
  await handlers['call-user']({ consultationId: consultation.id });
  expect(socket.emit).toHaveBeenCalledWith('call-ringing', { consultationId: consultation.id });
  const { key } = seen[0].body;
  const decline = (k) => request(app).post('/api/push/decline').send({ consultationId: consultation.id, key: k, device: VOIP });
  await decline('чужой'); await decline(undefined);
  expect(told).toEqual([]);
  await decline(key);
  expect(told).toContainEqual([`user:${lawyer.id}`, 'call-declined', { consultationId: consultation.id, byUserId: client.id }]);
  expect(await models.Notification.count({ where: { userId: client.id } })).toBe(0); // отказ — не пропущенный
});

test('отмена не обгоняет звонок: пуши одному телефону идут по порядку', async () => {
  await post({ token: VOIP, kind: 'ios_voip' });
  seen = [];
  const ring = phoneService.ring(client.id, { consultationId: 'c3' });
  await new Promise((r) => { setTimeout(r, 5); });
  await Promise.all([ring, phoneService.hush(client.id, 'c3')]);
  expect(seen.map((s) => s.body.kind)).toEqual(['call', 'call_cancel']);
});
