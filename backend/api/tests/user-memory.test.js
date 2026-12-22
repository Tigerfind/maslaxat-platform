// Память elex о человеке: согласие, «Не надо», стирание вместе с беседой и аккаунтом, чужим не видна.
const request = require('supertest');
const app = require('../src/server');
const aiEngine = require('../src/services/aiEngine');
const legalAi = require('../src/services/legalAi');
const { extract, fits, remember, MAX } = require('../src/services/userMemory');
const { historyFor } = require('../src/services/chatMemory');
const { purgeOldChats } = require('../src/services/reminderService');
const { resetDb, models, tokenFor, makeClient, makeLawyer } = require('./helpers');

const { AIConversation, AIFact, AIMessage, User } = models;
const SAID = 'Меня зовут Азиз, у меня ИП в Самарканде. Арендатор не платит, что делать?';
const FOUND = [{ kind: 'name', text: 'Зовут Азиз', quote: 'меня зовут Азиз' }, { kind: 'fact', text: 'ИП в Самарканде', quote: 'ИП в Самарканде' }];
let me; let asked; let chat;
const as = (user) => (method, path, body) => request(app)[method](`/api/client/ai-chat${path}`).set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
const say = async (message = SAID, extra = {}) => (await as(me)('post', '/message', { message, ...extra })).body;
const facts = async (user = me) => (await as(user)('get', '/memory')).body.facts;

beforeEach(async () => {
  await resetDb();
  me = await makeClient();
  asked = jest.spyOn(aiEngine, 'ask').mockResolvedValue({ reply: 'Направьте претензию.', sources: [], blocks: {} });
  chat = jest.spyOn(legalAi, 'plainChat').mockResolvedValue(JSON.stringify(FOUND));
});
afterEach(() => jest.restoreAllMocks());

test('без согласия не запоминает и модель об этом не спрашивает; с согласием — запоминает и подсказывает в новой беседе', async () => {
  expect((await say()).remembered).toEqual([]);
  expect(chat).not.toHaveBeenCalled();
  await as(me)('put', '/memory', { on: true });
  const answer = await say();
  expect(answer.remembered.map((f) => [f.kind, f.text])).toEqual([['name', 'Зовут Азиз'], ['fact', 'ИП в Самарканде'], ['lang', 'ru']]);
  expect((await facts())[1].conversation.id).toBe(answer.conversationId);
  await say('А если он съедет?');
  expect(asked.mock.calls[2][0].history[0].content).toMatch(/Зовут Азиз\n- ИП в Самарканде$/);
});

test('«Не надо» стирает строку сразу; стёртый язык сам не возвращается; чужое не видно и не стирается', async () => {
  await as(me)('put', '/memory', { on: true });
  const { remembered } = await say();
  const other = await makeClient('other@test.uz');
  expect(await facts(other)).toEqual([]);
  await as(other)('delete', `/memory/${remembered[0].id}`);
  await as(other)('delete', '/memory');
  expect(await facts()).toHaveLength(3);
  for (const f of remembered) await as(me)('delete', `/memory/${f.id}`);
  expect(await facts()).toEqual([]);
  chat.mockResolvedValue('[]');
  expect((await say('Что мне делать, если он не платит?')).remembered).toEqual([]);
});

test('факт уходит вместе с беседой: удаление одной, всех, по сроку; и вместе с аккаунтом', async () => {
  await as(me)('put', '/memory', { on: true });
  const first = await say();
  await as(me)('delete', `/conversations/${first.conversationId}`);
  expect(await AIFact.count()).toBe(0);
  await say(); await as(me)('delete', '/conversations');
  expect(await AIFact.count()).toBe(0);
  await say(); await User.update({ settings: { aiRetentionDays: 30 } }, { where: { id: me.id } });
  await purgeOldChats(new Date(Date.now() + 31 * 864e5));
  expect([await AIConversation.count(), await AIFact.count()]).toEqual([0, 0]);
  await models.AiUsage.destroy({ where: {} }); // дневной лимит вопросов здесь ни при чём
  const { conversationId } = await say();
  expect(await AIFact.count()).toBeGreaterThan(0);
  await AIMessage.destroy({ where: { conversationId } });
  await User.sequelize.query('DELETE FROM users WHERE id = :id', { replacements: { id: me.id } });
  expect(await AIFact.count()).toBe(0);
});

test('выключил — всё стёрто; юристу память не включить; фактов не больше 20', async () => {
  await as(me)('put', '/memory', { on: true });
  const { conversationId } = await say();
  await remember(me.id, conversationId, Array.from({ length: 25 }, (_, i) => ({ kind: 'fact', text: `факт ${i}` })));
  expect(await AIFact.count({ where: { kind: 'fact' } })).toBe(MAX);
  expect((await as(me)('put', '/memory', { on: false })).body).toMatchObject({ on: false, facts: [] });
  expect(await remember(me.id, conversationId, [{ kind: 'fact', text: 'опоздал' }])).toEqual([]);
  const { user } = await makeLawyer();
  expect((await as(user)('put', '/memory', { on: true })).status).toBe(403);
});

test('запретное и выдуманное не проходит, даже если модель это вернула', async () => {
  for (const bad of ['Болен диабетом', 'У меня гепатит', 'ВИЧ', 'Паспорт AA1234567', 'Карта 8600 1234 5678 9012', 'Был судим', 'Жена работает врачом', 'Отамнинг уйи', 'Onam shifokor', 'Телефон +998 90 123 45 67']) expect([bad, fits(bad)]).toEqual([bad, false]);
  for (const ok of ['ИП в Самарканде', 'Директор ООО', 'Отапливает теплицы', 'Онлайн-магазин одежды', 'Самарқандда ЯТТ', 'Freelance designer']) expect([ok, fits(ok)]).toEqual([ok, true]);
  const model = async () => JSON.stringify([{ kind: 'fact', text: 'Живёт в Бухаре', quote: 'живу в Бухаре' }, { kind: 'name', text: 'Акмал', quote: 'Арендатор' }, { kind: 'fact', text: 'Арендодатель', quote: 'ИП в Самарканде' }]);
  expect(await extract(SAID, [], 'ru', model)).toEqual([{ kind: 'fact', text: 'Арендодатель' }]);
  expect(await extract(SAID, [], 'ru', async () => 'не json')).toEqual([]);
});

test('пара «обо мне» не вытесняется из окна, которое читает elex', () => {
  const about = [{ role: 'user', content: 'обо мне' }, { role: 'assistant', content: 'ок' }];
  const messages = Array.from({ length: 14 }, (_, i) => ({ text: `${i}`, isUser: i % 2 === 0, createdAt: new Date(i) }));
  for (const memory of [null, { text: '- сжато', lang: 'ru' }]) {
    const history = historyFor({ memory }, messages, about);
    expect(history.length).toBeLessThanOrEqual(8);
    expect(history[0].content).toBe('обо мне');
  }
});
