// «Спасибо», «как ты», «кто так пишет» elex отвечает без модели (quick: true): вопрос из дневного лимита за них не берём.
// Настоящий вопрос, спрятанный за «спасибо», бесплатным не становится: решает elex, а не слова в начале.
process.env.AI_FREE_LIMIT = '3';
const mockStore = {};
const mockRedis = {
  incr: async (k) => { mockStore[k] = (mockStore[k] || 0) + 1; return mockStore[k]; },
  decr: async (k) => { mockStore[k] = (mockStore[k] || 0) - 1; return mockStore[k]; },
  expire: async () => 1, get: async (k) => (k in mockStore ? String(mockStore[k]) : null), set: async (k, v) => { mockStore[k] = v; return 'OK'; }, del: async (k) => { delete mockStore[k]; return 1; },
};
jest.mock('../src/config/redis', () => ({ ...jest.requireActual('../src/config/redis'), getRedis: () => mockRedis }));
const http = require('http');
const request = require('supertest');
const app = require('../src/server');
const { resetDb, sequelize, makeClient, tokenFor } = require('./helpers');

const SMALL = /^(спасибо|как ты|кто ты)$/i;
let server; let asked; let old; // old — прежний elex: о quick не знает
const settle = () => new Promise((r) => { setTimeout(r, 30); });
const used = (user) => Object.entries(mockStore).find(([k]) => k.startsWith(`ai_limit:${user.id}:`))?.[1] || 0;
const say = (user, message, files = []) => {
  const r = request(app).post('/api/ai/chat/message').set('Authorization', `Bearer ${tokenFor(user)}`).field('message', message);
  files.forEach(([data, name]) => r.attach('files', data, name));
  return r;
};

beforeAll(async () => {
  await resetDb();
  await new Promise((done) => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => {
        const b = JSON.parse(body); asked.push(b);
        const words = b.elex?.said || b.messages[b.messages.length - 1].content;
        const quick = !old && SMALL.test(words.trim());
        const frame = !old && !quick && b.elex?.quick_only ? { error: { code: 'not_quick', message: '' } }
          : { elex: { message: quick ? 'Пожалуйста!' : 'Ответ по закону.', ...(!old && { quick }) } };
        res.writeHead(200); res.end(`data: ${JSON.stringify(frame)}\n\ndata: [DONE]\n\n`);
      });
    }).listen(0, '127.0.0.1', done);
  });
});
afterAll(async () => { await new Promise((done) => { server.close(done); }); await sequelize.close(); });
beforeEach(() => {
  asked = []; old = false; Object.keys(mockStore).forEach((k) => delete mockStore[k]);
  Object.assign(process.env, { AI_ENGINE: 'elex', ELEX_URL: `http://127.0.0.1:${server.address().port}/v1`, ELEX_KEY: 'k' });
});
afterEach(() => { delete process.env.AI_ENGINE; process.env.ELEX_URL = ''; process.env.ELEX_KEY = ''; });

test('быстрый ответ возвращает вопрос в лимит, настоящий — тратит; «спасибо» с вопросом внутри тоже тратит', async () => {
  const user = await makeClient('quick1@test.uz');
  for (const text of ['спасибо', 'как ты', 'кто ты', 'спасибо', 'как ты']) expect((await say(user, text)).status).toBe(200); // eslint-disable-line no-await-in-loop
  await settle();
  expect(used(user)).toBe(0);
  expect((await say(user, 'Спасибо! А сколько ждать ответа на претензию?')).body.message).toBe('Ответ по закону.');
  await settle();
  expect(used(user)).toBe(1);
});

test('лимит кончился: «спасибо» получает ответ, вопрос — тот же 429, до модели он не доходит', async () => {
  const user = await makeClient('quick2@test.uz');
  for (let i = 0; i < 3; i += 1) expect((await say(user, `Вопрос о залоге ${i}`)).status).toBe(200); // eslint-disable-line no-await-in-loop
  const thanks = await say(user, 'спасибо');
  expect([thanks.status, thanks.body.message]).toEqual([200, 'Пожалуйста!']);
  const more = await say(user, 'спасибо, а как вернуть залог');
  expect(more.status).toBe(429);
  expect(more.body).toMatchObject({ limit: 3, upgradeTo: 'basic' });
  expect(asked[asked.length - 1].elex.quick_only).toBe(true); // elex отказал сам, модель не звал
  await settle();
  expect(used(user)).toBe(3);
});

test('файл под словом «спасибо» после лимита не проходит, в лимите — обычный вопрос', async () => {
  const user = await makeClient('quick3@test.uz');
  const file = [Buffer.from('Договор аренды. Залог 5 000 000 сум.'), 'dogovor.txt'];
  expect((await say(user, 'спасибо', [file])).body.message).toBe('Ответ по закону.'); // слова отдельно elex не получил
  expect(asked[0].elex.said).toBeUndefined();
  await settle();
  expect(used(user)).toBe(1);
  await say(user, 'Вопрос раз'); await say(user, 'Вопрос два');
  const before = asked.length;
  expect((await say(user, 'спасибо', [file])).status).toBe(429);
  expect(asked.length).toBe(before);
});

test('прежний elex, который о quick не знает, после лимита не спрашиваем: бесплатных ответов по ошибке не будет', async () => {
  old = true;
  const user = await makeClient('quick4@test.uz');
  for (let i = 0; i < 3; i += 1) await say(user, `Вопрос ${i}`); // eslint-disable-line no-await-in-loop
  const before = asked.length;
  expect((await say(user, 'спасибо')).status).toBe(429);
  expect(asked.length).toBe(before);
});
