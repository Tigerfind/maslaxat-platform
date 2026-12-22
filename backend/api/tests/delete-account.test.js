jest.mock('../src/services/emailService', () => ({ sendMail: jest.fn(async () => ({ messageId: 'm' })) }));
const request = require('supertest');
const app = require('../src/server');
const { sendMail } = require('../src/services/emailService');
const { resetDb, models, tokenFor, makeClient, makeAdmin } = require('./helpers');

beforeAll(async () => { await resetDb(); });

test('заявка на удаление: обращение админу со сроком 30 дней, человеку — уведомление и письмо', async () => {
  const admin = await makeAdmin('deladmin@test.uz');
  const client = await makeClient('delclient@test.uz');
  const res = await request(app).post('/api/support/delete-account')
    .set('Authorization', `Bearer ${tokenFor(client)}`).send({ reason: 'Больше не нужно' });
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({ days: 30, mailed: true });
  const ticket = await models.SupportTicket.findOne({ where: { userId: client.id } });
  expect(ticket.subject).toBe('Удаление аккаунта');
  expect(ticket.message).toMatch(/30 дней/);
  expect(ticket.message).toMatch(/Больше не нужно/);
  const mine = await models.Notification.findOne({ where: { userId: client.id } });
  expect(mine.message).toMatch(/в течение 30 дней/);
  expect(await models.Notification.count({ where: { userId: admin.id } })).toBe(1);
  expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ to: 'delclient@test.uz', text: expect.stringMatching(/30 дней/) }));
});

test('вход только через Telegram — письма нет, заявка всё равно принята; без входа — 401', async () => {
  sendMail.mockClear();
  const client = await makeClient('123@telegram.local');
  const res = await request(app).post('/api/support/delete-account').set('Authorization', `Bearer ${tokenFor(client)}`).send({});
  expect(res.status).toBe(201);
  expect(res.body.mailed).toBe(false);
  expect(sendMail).not.toHaveBeenCalled();
  expect((await request(app).post('/api/support/delete-account').send({})).status).toBe(401);
});
