const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, makeLawyer } = require('./helpers');
const { run } = require('../src/scripts/hideTrainingLawyers');

beforeAll(async () => { await resetDb(); });

const catalogNames = async () => (await request(app).get('/api/lawyers')).body.lawyers.map((l) => l.name);

test('учебные юристы уходят из каталога и открытого профиля, настоящий остаётся; --restore возвращает как было', async () => {
  const { user: training } = await makeLawyer('ivanov@maslaxat.uz');
  await training.update({ name: 'Иванов Иван' });
  const { user: real } = await makeLawyer('real.lawyer@test.uz');
  await real.update({ name: 'Настоящий Юрист' });
  expect(await catalogNames()).toEqual(expect.arrayContaining(['Иванов Иван', 'Настоящий Юрист']));

  expect(await run(models)).toEqual(['ivanov@maslaxat.uz']);
  expect(await run(models)).toEqual([]); // повтор ничего не трогает
  expect(await catalogNames()).toEqual(['Настоящий Юрист']);
  expect((await request(app).get(`/api/lawyers/${training.id}`)).status).toBe(404);
  expect(await models.User.count({ where: { email: 'ivanov@maslaxat.uz' } })).toBe(1); // запись цела

  expect(await run(models, { restore: true })).toEqual(['ivanov@maslaxat.uz']);
  expect((await models.LawyerProfile.findOne({ where: { userId: training.id } })).verificationStatus).toBe('approved');
  expect(await catalogNames()).toEqual(expect.arrayContaining(['Иванов Иван', 'Настоящий Юрист']));
});

test('пустой каталог отвечает пустым списком, а не ошибкой', async () => {
  await run(models);
  await models.LawyerProfile.update({ verificationStatus: 'pending_review' }, { where: {} });
  const res = await request(app).get('/api/lawyers');
  expect(res.status).toBe(200);
  expect(res.body.lawyers).toEqual([]);
  expect(res.body.total).toBe(0);
});
