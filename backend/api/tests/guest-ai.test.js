// Один разбор ИИ для гостя: лимит на адрес, общий потолок дня, понятные коды, беседа после входа.
const mockStore = new Map();
const mockRedis = {
  incr: async (k) => { mockStore.set(k, (Number(mockStore.get(k)) || 0) + 1); return mockStore.get(k); },
  decr: async (k) => { mockStore.set(k, (Number(mockStore.get(k)) || 0) - 1); return mockStore.get(k); },
  expire: async () => 1,
  get: async (k) => (mockStore.has(k) ? String(mockStore.get(k)) : null),
  set: async (k, v, o = {}) => { if (o.NX && mockStore.has(k)) return null; mockStore.set(k, v); return 'OK'; },
  del: async (k) => (mockStore.delete(k) ? 1 : 0),
};
jest.mock('../src/config/redis', () => ({ ...jest.requireActual('../src/config/redis'), getRedis: () => mockRedis }));
const mockAsk = jest.fn();
jest.mock('../src/services/aiEngine', () => ({ ...jest.requireActual('../src/services/aiEngine'), ask: (...a) => mockAsk(...a) }));

const request = require('supertest');
const app = require('../src/server');
const legalAi = require('../src/services/legalAi');
const { aiDay } = require('../src/middleware/aiLimit');
const { resetDb, makeClient, tokenFor, models } = require('./helpers');

const Q = 'Сосед затопил квартиру и не хочет платить за ремонт';
const guest = (body = { message: Q }) => request(app).post('/api/ai/guest').send(body);
const claimAs = (user, claim) => request(app).post('/api/ai/guest/claim').set('Authorization', `Bearer ${tokenFor(user)}`).send({ claim });

beforeAll(resetDb);
beforeEach(() => { mockStore.clear(); mockAsk.mockReset().mockResolvedValue({ reply: 'Ответ.', category: null, sources: [{ ref: 'ст. 985 ГК РУз' }], blocks: { verdict: 'Сосед обязан возместить вред.' } }); });

test('длина вопроса ограничена, попытка при этом не тратится', async () => {
  expect((await guest({ message: 'коротко' })).body.code).toBe('GUEST_TEXT');
  expect((await guest({ message: 'а'.repeat(601) })).status).toBe(400);
  expect(mockAsk).not.toHaveBeenCalled();
  expect((await guest()).status).toBe(200);
});

test('один ответ в день на адрес: второй — 429 GUEST_LIMIT, ИИ второй раз не зовём', async () => {
  const first = await guest();
  expect(first.body).toMatchObject({ message: 'Ответ.', blocks: { verdict: 'Сосед обязан возместить вред.' } });
  expect(first.body.claim).toMatch(/^[0-9a-f]{48}$/);
  const second = await guest();
  expect(second.status).toBe(429);
  expect(second.body.code).toBe('GUEST_LIMIT');
  expect(mockAsk).toHaveBeenCalledTimes(1);
});

test('сбой ИИ — 503 AI_UNAVAILABLE и попытка возвращается; общий потолок дня — 503 GUEST_CAP', async () => {
  mockAsk.mockRejectedValueOnce(new legalAi.AiUnavailableError());
  const failed = await guest();
  expect(failed.status).toBe(503);
  expect(failed.body.code).toBe('AI_UNAVAILABLE');
  expect((await guest()).status).toBe(200); // тот же адрес: неуспех попытку не сжёг
  mockStore.clear();
  const all = `ai_guest:all:${aiDay()}`;
  mockStore.set(all, 200);
  const capped = await guest();
  expect(capped.status).toBe(503);
  expect(capped.body.code).toBe('GUEST_CAP');
  expect(mockStore.get(all)).toBe(200); // и счётчики вернулись
});

test('после входа вопрос и ответ становятся беседой: повтор отдаёт ту же, чужой и поддельный ключ — 404', async () => {
  const { claim } = (await guest()).body;
  const owner = await makeClient('guest-owner@test.uz');
  const other = await makeClient('guest-other@test.uz');
  const made = await claimAs(owner, claim);
  expect(made.status).toBe(201);
  const messages = await models.AIMessage.findAll({ where: { conversationId: made.body.conversationId }, order: [['createdAt', 'ASC']] });
  expect(messages.map((m) => [m.isUser, m.text])).toEqual([[true, Q], [false, 'Ответ.']]);
  expect(messages[1].blocks.verdict).toBe('Сосед обязан возместить вред.');
  expect((await claimAs(owner, claim)).body.conversationId).toBe(made.body.conversationId);
  expect((await claimAs(other, claim)).status).toBe(404);
  expect((await claimAs(owner, 'f'.repeat(48))).body.code).toBe('GUEST_CLAIM_GONE');
  expect(await models.AIConversation.count({ where: { userId: owner.id } })).toBe(1);
});

test('сбой записи беседы не запирает ключ: повтор тем же человеком создаёт беседу, сообщений-сирот нет', async () => {
  const { claim } = (await guest()).body;
  const owner = await makeClient('guest-retry@test.uz');
  const spy = jest.spyOn(models.AIMessage, 'create').mockRejectedValueOnce(new Error('db down'));
  expect((await claimAs(owner, claim)).status).toBe(500);
  spy.mockRestore();
  expect(await models.AIConversation.count({ where: { userId: owner.id } })).toBe(0);
  expect((await claimAs(owner, claim)).status).toBe(201);
});

test('ответ не удалось сохранить — ключ не выдаём, ответ отдаём', async () => {
  const set = mockRedis.set;
  mockRedis.set = async () => { throw new Error('redis down'); };
  const res = await guest();
  mockRedis.set = set;
  expect(res.status).toBe(200);
  expect(res.body.claim).toBeNull();
});
