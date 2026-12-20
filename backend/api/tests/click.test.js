process.env.CLICK_SERVICE_ID = '4242'; process.env.CLICK_MERCHANT_ID = '17'; process.env.CLICK_SECRET_KEY = 'test-secret';
const crypto = require('crypto');
const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, makeClient, makeLawyer } = require('./helpers');

const { Consultation, Payment } = models;
beforeAll(resetDb, 60000);
afterAll(() => ['CLICK_SERVICE_ID', 'CLICK_MERCHANT_ID', 'CLICK_SECRET_KEY'].forEach((k) => delete process.env[k]));

const call = (body, secret = 'test-secret') => {
  const b = { service_id: '4242', sign_time: '2026-12-20 10:00:00', error: '0', error_note: '', ...body };
  const sign = crypto.createHash('md5').update(`${b.click_trans_id}${b.service_id}${secret}${b.merchant_trans_id}${b.action === '1' ? b.merchant_prepare_id : ''}${b.amount}${b.action}${b.sign_time}`).digest('hex');
  return request(app).post('/api/payments/click').type('form').send({ ...b, sign_string: sign }).then((r) => r.body);
};

let n = 0;
const booked = async () => {
  n += 1;
  const client = await makeClient(`click${n}@test.uz`);
  const { user: lawyer, lp } = await makeLawyer(`clicklaw${n}@test.uz`);
  const consultation = await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'q', status: 'payment_pending', price: 200000 });
  const payment = await Payment.create({ consultationId: consultation.id, userId: client.id, amount: 200000, provider: 'click', status: 'pending' });
  return { consultation, payment, lp, base: { click_trans_id: `${1000 + n}`, merchant_trans_id: payment.id, amount: '200000.00' } };
};

test('Click: подготовка и списание, повтор списания не начисляет второй раз', async () => {
  const { consultation, payment, lp, base } = await booked();
  const prepared = await call({ ...base, action: '0' });
  expect(prepared).toMatchObject({ error: 0, merchant_prepare_id: expect.any(Number) });
  const complete = { ...base, action: '1', merchant_prepare_id: String(prepared.merchant_prepare_id) };
  const both = await Promise.all([call(complete), call(complete)]);
  expect(both.map((r) => r.error)).toEqual([0, 0]);
  await Promise.all([payment.reload(), consultation.reload(), lp.reload()]);
  expect([payment.status, consultation.status, Number(lp.pendingBalance)]).toEqual(['paid', 'pending', 200000]);
  expect((await call({ ...base, click_trans_id: '9', action: '0' })).error).toBe(-4);
});

test('Click: чужая подпись, другая сумма, чужой платёж и списание без подготовки не проходят', async () => {
  const { payment, base } = await booked();
  expect((await call({ ...base, action: '0' }, 'other')).error).toBe(-1);
  expect((await call({ ...base, amount: '1000', action: '0' })).error).toBe(-2);
  expect((await call({ ...base, merchant_trans_id: crypto.randomUUID(), action: '0' })).error).toBe(-5);
  expect((await call({ ...base, action: '1', merchant_prepare_id: '1' })).error).toBe(-6);
  await payment.reload();
  expect(payment.status).toBe('pending');
});

test('Click: человек отменил оплату — бронь остаётся и её можно оплатить снова', async () => {
  const { payment, base } = await booked();
  const first = await call({ ...base, action: '0' });
  expect((await call({ ...base, action: '1', merchant_prepare_id: String(first.merchant_prepare_id), error: '-5017' })).error).toBe(-9);
  await payment.reload();
  expect(payment.status).toBe('pending');
  expect((await call({ ...base, click_trans_id: '77', action: '0' })).error).toBe(0);
});
