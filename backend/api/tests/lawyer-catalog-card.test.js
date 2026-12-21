const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, makeLawyer } = require('./helpers');

beforeEach(resetDb);

test('список отдаёт для карточки описание, навыки, текущую работу и вуз; поиск находит по навыку', async () => {
  const { user } = await makeLawyer('card@test.uz', { skills: ['Due diligence', 'Претензии'] });
  await models.LawyerExperience.bulkCreate([
    { userId: user.id, organization: 'Старый банк', position: 'Юрист', startDate: '2012-01-01', endDate: '2019-12-31', description: 'секрет прошлой работы', displayOrder: 0 },
    { userId: user.id, organization: 'Legal Partners', position: 'Партнёр', startDate: '2020-02-01', isCurrent: true, description: 'секрет текущей работы', displayOrder: 1 },
  ]);
  await models.LawyerEducation.create({ userId: user.id, university: 'ТГЮУ', specialty: 'Юриспруденция' });

  const res = await request(app).get('/api/lawyers?search=diligence');
  expect(res.status).toBe(200);
  const card = res.body.lawyers.find((item) => item.id === user.id);
  expect(card.profile).toEqual(expect.objectContaining({
    professionalTitle: 'Тестовый адвокат',
    description: expect.stringContaining('Опытный юрист'),
    skills: ['Due diligence', 'Претензии'],
    currentJob: { position: 'Партнёр', organization: 'Legal Partners', startDate: '2020-02-01' },
    school: 'ТГЮУ',
  }));
  expect(JSON.stringify(res.body)).not.toContain('секрет');
});

test('без опыта и вуза полей нет — карточка не пишет заглушек', async () => {
  const { user } = await makeLawyer('bare@test.uz');
  const res = await request(app).get('/api/lawyers');
  const card = res.body.lawyers.find((item) => item.id === user.id);
  expect(card.profile.currentJob).toBeUndefined();
  expect(card.profile.school).toBeUndefined();
});
