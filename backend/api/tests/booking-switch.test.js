const request = require('supertest');
const app = require('../src/server');
const { resetDb, tokenFor, makeClient, makeLawyer } = require('./helpers');

let client; let lawyer;
beforeAll(async () => {
  await resetDb();
  client = await makeClient();
  ({ user: lawyer } = await makeLawyer());
});
afterEach(() => { delete process.env.BOOKING_ENABLED; });

const caps = async () => (await request(app).get('/api/system/capabilities')).body;
const book = () => request(app).post(`/api/lawyers/${lawyer.id}/book`).set('Authorization', `Bearer ${tokenFor(client)}`)
  .send({ acceptedTerms: true, legalVersion: '2026-08-13', type: 'chat', duration: 30 });

test('BOOKING_ENABLED=0 закрывает запись: приложение видит booking:false, сервер отвечает 503 и брони не создаёт', async () => {
  process.env.BOOKING_ENABLED = '0';
  expect((await caps()).booking).toBe(false);
  const res = await book();
  expect(res.status).toBe(503);
  expect(res.body.code).toBe('BOOKING_CLOSED');
});

test('без переменной запись открыта, только когда есть чем платить; BOOKING_ENABLED=1 открывает принудительно', async () => {
  const { bookingOpen } = require('../src/services/paymeCheckout');
  const env = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production'; // на бою тестовой оплаты нет, а Click не подключён
  try {
    expect(bookingOpen()).toBe(false);
    process.env.BOOKING_ENABLED = '1';
    expect(bookingOpen()).toBe(true);
  } finally { process.env.NODE_ENV = env; }
  delete process.env.BOOKING_ENABLED;
  expect((await caps()).booking).toBe(true); // в тестах оплата тестовая
  expect((await book()).body.code).not.toBe('BOOKING_CLOSED');
});
