// Подсказка цены в анкете: по специализации, если там от трёх юристов; иначе по всем; меньше трёх — молчим.
const request = require('supertest');
const app = require('../src/server');
const { resetDb, makeLawyer } = require('./helpers');

beforeAll(resetDb);

const add = (email, profile) => makeLawyer(email, { verificationSubmittedAt: new Date(), ...profile });

test('двое юристов — подсказки нет', async () => {
  await add('p1@test.uz', { price: 100000, specializations: ['family'] });
  await add('p2@test.uz', { price: 200000, specializations: ['family'] });
  expect((await request(app).get('/api/lawyers/price-hint?spec=family')).body).toBeNull();
});

test('по специализации, когда их трое; иначе по всем; черновики и сид не в счёт', async () => {
  await add('p3@test.uz', { price: 300000, specializations: ['family'] });
  await add('p4@test.uz', { price: 900000, specializations: ['tax'] });
  await add('draft@test.uz', { price: 5000000, specializations: ['family'], verificationStatus: 'pending_review' });
  await add('seed@maslaxat.uz', { price: 5000000, specializations: ['family'] });
  const fam = (await request(app).get('/api/lawyers/price-hint?spec=family')).body;
  expect(fam).toEqual({ spec: 'family', count: 3, low: 100000, mid: 200000, high: 300000 });
  const tax = (await request(app).get('/api/lawyers/price-hint?spec=tax')).body;
  expect(tax).toEqual(expect.objectContaining({ spec: null, count: 4, mid: 300000 }));
});
