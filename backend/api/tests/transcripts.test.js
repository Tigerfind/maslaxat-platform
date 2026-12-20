// Запись разговора: согласие обоих, свой микрофон у каждого, расшифровка на подставной службе распознавания.
const http = require('http');
const fs = require('fs');
const path = require('path');
const request = require('supertest');

let answers = {}; // что «услышала» служба: по содержимому звука
const seen = { auth: new Set(), deleted: 0 };
const stt = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c)).on('end', () => {
    seen.auth.add(req.headers.authorization);
    const [, , , id, what, n] = req.url.split('?')[0].split('/');
    const body = Buffer.concat(chunks);
    const job = stt.jobs[id];
    let out = {};
    if (req.method === 'POST' && !id) { out = { id: `job${Object.keys(stt.jobs).length}` }; stt.jobs[out.id] = []; }
    if (what === 'pieces') job[n] = body;
    if (req.method === 'GET') { const a = answers[Buffer.concat(job).toString()]; out = a ? { status: 'done', segments: a } : { status: 'failed', error: 'шум' }; }
    if (req.method === 'DELETE') seen.deleted += 1;
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(out));
  });
});
stt.jobs = {};

process.env.TRANSCRIPT_FLUSH_MS = '300';
process.env.STT_POLL_MS = '10';
const app = require('../src/server');
const { resetDb, models, tokenFor, makeClient, makeLawyer } = require('./helpers');

let client; let lawyer; let stranger; let id;
const as = (user) => (method, url = '', body) => request(app)[method](`/api/consultations/${id}/transcript${url}`).set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
const sound = (user, query, text) => request(app).put(`/api/consultations/${id}/transcript/audio${query}`).set('Authorization', `Bearer ${tokenFor(user)}`).set('Content-Type', 'application/octet-stream').send(Buffer.from(text));
const until = async (status) => {
  for (let i = 0; i < 200; i += 1) {
    const { body } = await as(client)('get');
    if (body.status === status) return body;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`не дождались ${status}`);
};
const folder = async () => path.join(process.env.UPLOAD_DIR || './uploads', 'calls', (await models.CallTranscript.findOne({ where: { consultationId: id } })).id);

beforeAll(async () => {
  await resetDb();
  await new Promise((r) => { stt.listen(0, '127.0.0.1', r); });
  process.env.STT_URL = `http://127.0.0.1:${stt.address().port}`; process.env.STT_KEY = 'k';
  client = await makeClient('c@t.uz'); stranger = await makeClient('s@t.uz'); ({ user: lawyer } = await makeLawyer('l@t.uz'));
}, 60000);
afterAll(() => { stt.close(); delete process.env.STT_URL; delete process.env.STT_KEY; });
beforeEach(async () => { ({ id } = await models.Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'x', status: 'in_progress', callStartedAt: new Date() })); });

test('без согласия второго запись не идёт; просивший сам за него не ответит; чужой не видит ничего', async () => {
  expect((await as(lawyer)('post', '/ask')).body.status).toBe('asked');
  expect((await sound(lawyer, '?seq=0', 'звук')).status).toBe(409);
  expect((await as(lawyer)('post', '/answer', { yes: true })).status).toBe(409);
  for (const [m, u] of [['get', ''], ['post', '/answer'], ['delete', '']]) expect((await as(stranger)(m, u, { yes: true })).status).toBe(404);
  expect((await as(client)('post', '/answer', { yes: false })).body.status).toBe('declined');
  expect((await sound(client, '?seq=0', 'звук')).status).toBe(409);
  expect((await as(lawyer)('post', '/ask')).status).toBe(200); // попросить ещё раз можно
});

test('две дорожки сплетаются в один разговор, звук после этого удалён', async () => {
  answers = { 'клиент раз клиент два': [{ start: 0, end: 2, text: 'Здравствуйте.' }, { start: 2, end: 4, text: 'Меня уволили.' }, { start: 30, end: 31, text: 'Нет.' }], юрист: [{ start: 12, end: 14, text: 'Приказ показали?' }] };
  await as(lawyer)('post', '/ask', { language: 'ru' });
  expect((await as(client)('post', '/answer', { yes: true })).body.status).toBe('recording');
  const { take } = (await sound(client, '?seq=0', 'клиент раз ')).body;
  expect(take).toMatch(/^client-\d+$/);
  await sound(client, `?take=${take}&seq=1`, 'клиент два');
  await sound(client, `?take=${take}&seq=1`, 'клиент два'); // повтор после обрыва ничего не портит
  await sound(lawyer, '?seq=0', 'юрист');
  expect((await sound(lawyer, `?take=${take}&seq=2`, 'подмена')).status).toBe(400); // в чужую дорожку писать нельзя
  expect((await sound(lawyer, '?take=lawyer-../../x&seq=2', 'подмена')).status).toBe(400);
  const dir = await folder();
  expect((await as(client)('post', '/stop')).body.status).toBe('processing');

  const ready = await until('ready');
  expect(ready.segments.map((s) => [s.role, s.text])).toEqual([['client', 'Здравствуйте. Меня уволили.'], ['lawyer', 'Приказ показали?'], ['client', 'Нет.']]);
  expect(ready.other).toBe('Test Lawyer');
  expect(fs.existsSync(dir)).toBe(false);
  expect([...seen.auth]).toEqual(['Bearer k']);
  expect(seen.deleted).toBeGreaterThanOrEqual(2);
  expect((await sound(client, '?seq=0', 'поздно')).status).toBe(409);

  expect((await as(client)('delete')).status).toBe(200);
  expect((await as(lawyer)('get')).body.status).toBeNull();
});

test('служба не справилась: запись цела, можно повторить', async () => {
  answers = {};
  await as(client)('post', '/ask');
  await as(lawyer)('post', '/answer', { yes: true });
  await sound(client, '?seq=0', 'звук');
  await as(client)('post', '/stop');
  await until('failed');
  answers = { звук: [{ start: 0, end: 1, text: 'Алло' }] };
  await as(client)('post', '/retry');
  expect((await until('ready')).segments).toEqual([{ role: 'client', at: 0, text: 'Алло' }]);
});

test('служба не подключена — об этом честно сказано', async () => {
  const url = process.env.STT_URL; delete process.env.STT_URL;
  expect((await as(client)('post', '/ask')).status).toBe(503);
  expect((await as(client)('get')).body.available).toBe(false);
  process.env.STT_URL = url;
});
