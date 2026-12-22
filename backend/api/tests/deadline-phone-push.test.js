const request = require('supertest');
const app = require('../src/server');
const { models, resetDb, tokenFor, makeClient, makeLawyer } = require('./helpers');
const phoneService = require('../src/services/phoneService');
const { processDueReminders } = require('../src/services/deadlineReminderService');

const { ClientCase, CaseDeadline, DeadlineReminder, Matter, User } = models;
let client; let lawyer;

beforeAll(async () => {
  await resetDb();
  client = await makeClient();
  ({ user: lawyer } = await makeLawyer());
});
afterEach(() => jest.restoreAllMocks());

const dueCase = async (title) => {
  const legalCase = await ClientCase.create({ clientId: client.id, title, status: 'in_progress' });
  await Matter.create({ lawyerId: lawyer.id, clientId: client.id, clientCaseId: legalCase.id, title, rate: 100000, hoursFrom: 1, hoursTo: 2, status: 'active', acceptedAt: new Date(), caseSharedAt: new Date() });
  const deadline = await CaseDeadline.create({ clientCaseId: legalCase.id, title: 'Подать иск', dueAt: new Date(Date.now() + 86400000) });
  const at = new Date(Date.now() - 60000);
  await DeadlineReminder.create({ deadlineId: deadline.id, channel: 'in_app', intervalMinutes: 1440, remindAt: at, nextAttemptAt: at, idempotencyKey: `${deadline.id}:in_app:test` });
  return legalCase;
};

test('язык пушей сохраняется при регистрации телефона, чужие значения не пишутся', async () => {
  const send = (body) => request(app).post('/api/push/device').set('Authorization', `Bearer ${tokenFor(client)}`).send({ kind: 'ios', token: 'a'.repeat(64), ...body });
  expect((await send({ lang: 'en' })).status).toBe(200);
  expect((await User.findByPk(client.id)).settings.pushLang).toBe('en');
  await send({ lang: 'xx' });
  expect((await User.findByPk(client.id)).settings.pushLang).toBe('en');
});

test('напоминание о сроке приходит пушем клиенту и юристу, на их языке, без подробностей дела; повтор не шлёт второй раз', async () => {
  const notify = jest.spyOn(phoneService, 'notify').mockResolvedValue(1);
  const legalCase = await dueCase('Спор с соседом Ивановым');
  await processDueReminders();
  await processDueReminders();
  expect(notify).toHaveBeenCalledTimes(2);
  const byUser = Object.fromEntries(notify.mock.calls.map(([id, payload]) => [id, payload]));
  expect(byUser[client.id]).toEqual({ title: 'Deadline reminder', body: expect.stringMatching(/deadline/), metadata: { url: `/cases/${legalCase.id}` } });
  expect(byUser[lawyer.id].title).toBe('Напоминание о сроке');
  expect(byUser[lawyer.id].metadata.url).toBe('/lawyer/deadlines');
  for (const payload of Object.values(byUser)) expect(JSON.stringify(payload)).not.toMatch(/Иванов|Подать иск|Спор/);
});

test('кто выключил пуши в настройках, получает напоминание только в приложении', async () => {
  const notify = jest.spyOn(phoneService, 'notify').mockResolvedValue(1);
  await lawyer.reload();
  await lawyer.update({ settings: { ...(lawyer.settings || {}), pushNotifications: false } });
  await dueCase('Второе дело');
  await processDueReminders();
  expect(notify.mock.calls.map(([id]) => id)).toEqual([client.id]);
  expect(await models.Notification.count({ where: { userId: lawyer.id, type: 'case_deadline' } })).toBe(2);
});
