const request = require('supertest');
const app = require('../src/server');
const { resetDb, makeClient, tokenFor } = require('./helpers');

beforeAll(resetDb);

test('без Anthropic API чат отвечает 503, а не выдаёт шаблон за AI', async () => {
  const client = await makeClient('ai-unavailable@test.uz');
  const response = await request(app).post('/api/ai/chat/message')
    .set('Authorization', `Bearer ${tokenFor(client)}`)
    .send({ message: 'Юридический вопрос' });
  expect(response.status).toBe(503);
  expect(response.body.code).toBe('AI_UNAVAILABLE');
});

test('поток этапов: итог приходит последней строкой со своим статусом, слот лимита возвращается', async () => {
  const client = await makeClient('ai-stream@test.uz');
  const ask = () => request(app).post('/api/ai/chat/message')
    .set('Authorization', `Bearer ${tokenFor(client)}`).set('Accept', 'application/x-ndjson')
    .buffer(true).parse((res, done) => { let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => done(null, text)); })
    .send({ message: 'Юридический вопрос' });
  let last;
  for (let i = 0; i < 4; i += 1) { // бесплатных слотов три: без возврата четвёртый запрос упёрся бы в 429
    const response = await ask();
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/x-ndjson');
    const lines = response.body.trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[0]).toEqual({ stage: 'read', lang: 'ru' }); // язык хода — первой строкой, чтобы ход работы шёл на языке человека
    last = lines[lines.length - 1];
  }
  expect(last).toMatchObject({ done: true, status: 503, body: { code: 'AI_UNAVAILABLE' } });
});
