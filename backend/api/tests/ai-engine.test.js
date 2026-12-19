const request = require('supertest');
const app = require('../src/server');
const { resetDb, makeClient, tokenFor } = require('./helpers');
const { cleanBlocks, engineName } = require('../src/services/aiEngine');

beforeAll(resetDb);
afterEach(() => { delete process.env.AI_ENGINE; process.env.NODE_ENV = 'test'; });

test('cleanBlocks: неизвестное отбрасывает, битое убирает, пустое — null', () => {
  expect(cleanBlocks({
    verdict: ' Да. ', html: '<script>', risks: [{ level: 'ужас', what: 'срок', evil: 1 }, { threat: 'без what' }, null],
    steps: 'сломано', deadlines: [{ date: 'завтра', what: 'x' }, { date: '2026-12-30', what: 'иск' }],
    clarify: { question: 'Был приказ?', options: ['Да'] }, lawyer: { reason: 'Срок короткий', phone: '+998' },
  })).toEqual({
    verdict: 'Да.', risks: [{ level: 'medium', what: 'срок' }],
    deadlines: [{ date: '2026-12-30', what: 'иск' }], lawyer: { reason: 'Срок короткий' },
  });
  expect(cleanBlocks({ foo: 1 })).toBeNull();
  expect(cleanBlocks('текст')).toBeNull();
});

test('движок: по умолчанию current, mock в production не включается, незнакомое имя — current', () => {
  expect(engineName()).toBe('current');
  process.env.AI_ENGINE = 'нет такого';
  expect(engineName()).toBe('current');
  process.env.AI_ENGINE = 'mock';
  expect(engineName()).toBe('mock');
  process.env.NODE_ENV = 'production';
  expect(engineName()).toBe('current');
});

test('mock: ячейки приходят в ответе и остаются в истории; elex честно не подключён', async () => {
  const client = await makeClient('ai-engine@test.uz');
  const ask = (message) => request(app).post('/api/ai/chat/message').set('Authorization', `Bearer ${tokenFor(client)}`).send({ message });
  process.env.AI_ENGINE = 'mock';
  const full = await ask('Меня уволили');
  expect(full.status).toBe(200);
  expect(full.body.engine).toBe('mock');
  expect(full.body.blocks.deadlines[0].date).toBe('2026-12-30');
  expect((await ask('уточни')).body.blocks.clarify.options).toHaveLength(4);
  const history = await request(app).get(`/api/ai/chat/history/${full.body.conversationId}`).set('Authorization', `Bearer ${tokenFor(client)}`);
  expect(history.body.find((m) => !m.isUser).blocks.lawyer.specialization).toBe('Трудовое право');
  // ход работы остаётся в истории: этапы с отметками времени, первый — чтение вопроса
  const { trace } = history.body.find((m) => !m.isUser).blocks;
  expect(trace.log[0]).toEqual({ stage: 'read', t: 0 });
  expect(trace.end).toBeGreaterThanOrEqual(0);
  process.env.AI_ENGINE = 'elex';
  const elex = await ask('Вопрос');
  expect(elex.status).toBe(503);
  expect(elex.body.code).toBe('AI_UNAVAILABLE');
});

test('уточняющий вопрос из последней строки ответа становится ячейкой, строка не по форме остаётся в тексте', () => {
  const { clarifyFromText } = require('../src/services/aiEngine');
  const ok = clarifyFromText('Скорее всего, незаконно.\n\n**Что делать:**\n1. Подайте иск.\n\nУточните: по какому основанию вас уволили? | Сокращение штата | Нарушение дисциплины | Не знаю');
  expect(ok.clarify).toEqual({ question: 'По какому основанию вас уволили?', options: ['Сокращение штата', 'Нарушение дисциплины', 'Не знаю'] });
  expect(ok.text.endsWith('1. Подайте иск.')).toBe(true);
  const one = 'Ответ.\nУточните: когда вас уволили?';
  expect(clarifyFromText(one)).toEqual({ text: one, clarify: null });
  expect(clarifyFromText('Ответ без вопроса.').clarify).toBeNull();
});
