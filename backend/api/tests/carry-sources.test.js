const { carrySources, withCarried } = require('../src/services/carrySources');

const src = (ref) => ({ ref, text: 'текст статьи', url: 'https://lex.uz/x' });
const before = [src('ст. 150 ГК РУз'), src('ст. 154 ГК РУз'), src('ст. 324-3 КоАО РУз'), src('ст. 13 Закона РУз «О защите прав потребителей»')];
const refs = (text) => carrySources(text, [], before).map((s) => s.ref);

test('перевод сохраняет статьи прошлого ответа на всех языках', () => {
  expect(refs('Under Article 150 of the Civil Code the period is three years (Article 154).')).toEqual(['ст. 150 ГК РУз', 'ст. 154 ГК РУз']);
  expect(refs('Fuqarolik kodeksining 150-moddasiga ko‘ra muddat 3 yil.')).toEqual(['ст. 150 ГК РУз']);
  expect(refs('Фуқаролик кодексининг 154-моддаси ва МЖТКнинг 324-3-моддаси.')).toEqual(['ст. 154 ГК РУз', 'ст. 324-3 КоАО РУз']);
  expect(refs('Article 13 of the Law on Consumer Protection')).toEqual(['ст. 13 Закона РУз «О защите прав потребителей»']);
});

test('тот же номер из другого кодекса и неназванные статьи не подставляются', () => {
  expect(refs('Article 150 of the Labour Code')).toEqual([]);
  expect(refs('Mehnat kodeksining 154-moddasi')).toEqual([]);
  expect(refs('ст. 150 ГПК РУз')).toEqual([]);
  expect(refs('Article 15 of the Civil Code, 150 days')).toEqual([]);
  // номер есть в двух актах, а кодекс не назван — не угадываем
  expect(carrySources('See Article 150.', [], [...before, src('ст. 150 ТК РУз')])).toEqual([]);
});

test('свои статьи ответа не трогаются, беседа дополняется по порядку', () => {
  const own = [src('ст. 1 ТК РУз')];
  expect(carrySources('Article 150', own, before)).toBe(own);
  const list = withCarried([
    { isUser: false, text: 'ст. 150 ГК РУз', sources: before }, { isUser: true, text: 'на анг' },
    { isUser: false, text: 'Article 150 of the Civil Code', sources: [] }, { isUser: false, text: 'Fuqarolik kodeksining 150-moddasi', sources: null },
  ]);
  expect(list[1]).toEqual({ isUser: true, text: 'на анг' });
  expect(list.slice(2).map((m) => m.sources.map((s) => s.ref))).toEqual([['ст. 150 ГК РУз'], ['ст. 150 ГК РУз']]);
});

describe('POST /ai/chat/message', () => {
  const request = require('supertest');
  const app = require('../src/server');
  const aiEngine = require('../src/services/aiEngine');
  const { AIMessage } = require('../src/models');
  const { resetDb, makeClient, tokenFor } = require('./helpers');
  beforeAll(resetDb);
  afterEach(() => jest.restoreAllMocks());

  test('«на анг» без статей от ИИ: ответ и запись в беседе получают статьи прошлого ответа', async () => {
    const token = tokenFor(await makeClient());
    const say = (message, conversationId) => request(app).post('/api/ai/chat/message').set('Authorization', `Bearer ${token}`).send({ message, conversationId });
    const ask = jest.spyOn(aiEngine, 'ask');
    ask.mockResolvedValueOnce({ reply: 'Срок 3 года (ст. 150 ГК РУз).', category: null, sources: [src('ст. 150 ГК РУз')] });
    const first = await say('какой срок давности');
    expect(first.status).toBe(200);
    ask.mockResolvedValueOnce({ reply: 'Under Article 150 of the Civil Code it is three years.', category: null, sources: [] });
    const second = await say('на анг', first.body.conversationId);
    expect(second.status).toBe(200);
    expect(second.body.sources.map((s) => s.ref)).toEqual(['ст. 150 ГК РУз']);
    const saved = await AIMessage.findAll({ where: { conversationId: first.body.conversationId, isUser: false } });
    expect(saved.map((m) => m.sources.length)).toEqual([1, 1]);
    // уточняющий вопрос без статей проходит как раньше
    ask.mockResolvedValueOnce({ reply: 'О каком долге речь?', category: null, sources: [] });
    const third = await say('а у меня?', first.body.conversationId);
    expect([third.status, third.body.sources]).toEqual([200, []]);
  });
});
