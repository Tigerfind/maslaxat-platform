const request = require('supertest');
const { sequelize, models, resetDb, tokenFor, makeClient, makeLawyer } = require('./helpers');
const app = require('../src/server');
const aiEngine = require('../src/services/aiEngine');

const { Consultation, ClientCase, Matter } = models;
let client; let lawyer; let other; let matter;

const ask = (user, body) => request(app).post('/api/ai/chat/message').set('Authorization', `Bearer ${tokenFor(user)}`).send({ message: 'Какой срок исковой давности?', ...body });

beforeAll(async () => {
  await resetDb();
  client = await makeClient();
  ({ user: lawyer } = await makeLawyer());
  ({ user: other } = await makeLawyer('other-lawyer@test.uz'));
  const item = await ClientCase.create({ clientId: client.id, title: 'Зарплата', description: 'Работодатель не платит третий месяц' });
  const consultation = await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Не платят', specialization: 'labor', status: 'completed', price: 100000 });
  matter = await Matter.create({ lawyerId: lawyer.id, clientId: client.id, consultationId: consultation.id, clientCaseId: item.id, title: 'Взыскание зарплаты', scope: 'Претензия и иск', rate: 200000, hoursFrom: 2, hoursTo: 4, status: 'active', stage: 'pretrial' });
}, 120000);
afterEach(() => jest.restoreAllMocks());
afterAll(() => sequelize.close());

test('юрист спрашивает elex по своему делу: рассказ клиента — только когда клиент открыл материалы', async () => {
  const spy = jest.spyOn(aiEngine, 'ask').mockResolvedValue({ reply: 'Три года.', category: null, sources: [] });

  expect((await ask(other, { matterId: matter.id })).status).toBe(404); // чужое дело
  expect(spy).not.toHaveBeenCalled();

  const closed = await ask(lawyer, { matterId: matter.id });
  expect(closed.status).toBe(200);
  expect(closed.body.matter).toMatchObject({ id: matter.id, title: 'Взыскание зарплаты' });
  const brief = spy.mock.calls[0][0].history[0].content;
  expect(brief).toContain('Взыскание зарплаты');
  expect(brief).toContain('досудебная работа');
  expect(brief).not.toContain('третий месяц');
  expect(spy.mock.calls[0][0].question).toBe('Какой срок исковой давности?'); // вопрос идёт как есть, сводка — отдельно

  await matter.update({ caseSharedAt: new Date() });
  await ask(lawyer, { matterId: matter.id, conversationId: closed.body.conversationId });
  expect(spy.mock.calls[1][0].history[0].content).toContain('третий месяц');
  // в беседу пишется только вопрос, без сводки дела
  const saved = await models.AIMessage.findAll({ where: { conversationId: closed.body.conversationId, isUser: true } });
  expect(saved.every((m) => m.text === 'Какой срок исковой давности?')).toBe(true);
});
