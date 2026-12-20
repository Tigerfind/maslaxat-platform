// Список для главной: только прошедшие настоящую проверку, с фото и ценой от 50 000; учебные записи не попадают.
const request = require('supertest');
const app = require('../src/server');
const { resetDb, makeLawyer, models } = require('./helpers');

beforeAll(resetDb);

test('никого нет — пустой список и без диапазона', async () => {
  const res = await request(app).get('/api/lawyers/featured');
  expect(res.body).toEqual({ lawyers: [], total: 0, priceRange: null });
});

test('в список идут только проверенные с фото и ценой; диапазон считается по ним', async () => {
  const add = async (email, profile, user = { avatar: '/uploads/a.jpg' }) => {
    const { user: u } = await makeLawyer(email, { verificationSubmittedAt: new Date(), ...profile });
    await models.User.update(user, { where: { id: u.id } });
    return u.id;
  };
  const a = await add('real-a@test.uz', { price: 150000 });
  const b = await add('real-b@test.uz', { price: 400000 });
  await add('cheap@test.uz', { price: 49999 });
  await add('nophoto@test.uz', { price: 200000 }, { avatar: null });
  await add('pending@test.uz', { price: 200000, verificationStatus: 'pending_review' });
  await add('seedlike@test.uz', { price: 200000, verificationSubmittedAt: null }); // одобрен без подачи на проверку — так выглядит сид
  await add('ivanov@maslaxat.uz', { price: 200000 });
  await add('off@test.uz', { price: 200000 }, { avatar: '/uploads/a.jpg', isActive: false });
  const res = await request(app).get('/api/lawyers/featured');
  expect(res.body.lawyers.map((l) => l.id).sort()).toEqual([a, b].sort());
  expect(res.body.priceRange).toEqual({ min: 150000, max: 400000 });
  expect(res.body.lawyers[0]).toEqual(expect.objectContaining({ name: 'Test Lawyer', avatar: '/uploads/a.jpg', specialization: 'Гражданское право' }));
  expect(res.body.lawyers[0]).not.toHaveProperty('email');
  expect(res.body.lawyers[0]).not.toHaveProperty('balance');
});
