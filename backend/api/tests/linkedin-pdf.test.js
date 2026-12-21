const request = require('supertest');
const app = require('../src/server');
const resume = require('../src/services/linkedinResume');
const { resetDb, makeLawyer, makeClient, tokenFor } = require('./helpers');

beforeEach(resetDb);
afterEach(() => jest.restoreAllMocks());

const PDF = Buffer.from('%PDF-1.4 profile');
const send = (user, body = PDF, name = 'Profile.pdf') => request(app).post('/api/lawyer/profile/linkedin-pdf').set('Authorization', `Bearer ${tokenFor(user)}`).attach('file', body, name);

test('PDF профиля → поля анкеты, ничего не сохраняется и лишнее отсеяно', async () => {
  const { user } = await makeLawyer('li-pdf@test.uz');
  jest.spyOn(resume, 'textOf').mockResolvedValue('Anna Karimova '.repeat(20));
  jest.spyOn(resume, 'ask').mockResolvedValue({
    professionalTitle: 'Senior Associate', description: 'Корпоративный юрист.', location: 'Ташкент', linkedinUrl: 'linkedin.com/in/anna-k',
    experienceYears: '9', languages: ['ru', 'english'], specializations: ['Корпоративное право', 'Морское право'],
    skills: ['Due diligence', ' due diligence ', 'Переговоры', ''],
    experiences: [{ organization: 'Dentons', position: 'Senior Associate', startDate: '2019-03-01', endDate: '2031-99-01', isCurrent: 'да', description: '' }],
    educations: [{ university: 'ТГЮУ', specialty: 'Право', degree: 'LLM', startYear: '2013', endYear: '', country: '', city: '' }],
    certificates: [],
  });
  const res = await send(user);
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({
    professionalTitle: 'Senior Associate', linkedinUrl: 'https://www.linkedin.com/in/anna-k', experience: 9, languages: ['ru'], specializations: ['Корпоративное право'], skills: ['Due diligence', 'Переговоры'],
    experiences: [{ organization: 'Dentons', isCurrent: true, endDate: '' }], educations: [{ university: 'ТГЮУ', startYear: 2013, endYear: null }],
  });
  const { LawyerProfile } = require('../src/models');
  expect((await LawyerProfile.findOne({ where: { userId: user.id } })).professionalTitle).toBe('Тестовый адвокат');
});

test('не PDF, PDF без текста, сбой ИИ — понятный ответ; клиенту нельзя', async () => {
  const { user } = await makeLawyer('li-pdf2@test.uz');
  expect((await send(user, Buffer.from('MZ exe'), 'x.pdf')).body.error).toContain('Сохранить в PDF');
  jest.spyOn(resume, 'textOf').mockResolvedValue('скан');
  expect((await send(user)).status).toBe(422);
  resume.textOf.mockResolvedValue('Anna '.repeat(60));
  jest.spyOn(resume, 'ask').mockRejectedValue(new Error('gateway 500'));
  const failed = await send(user);
  expect(failed.status).toBe(502);
  expect(failed.body.error).toContain('Попробуйте ещё раз');
  expect((await send(await makeClient('li-cl@test.uz'))).status).toBe(403);
});

test('навыки: черновик хранит до 15 без повторов, клиент видит их в профиле и каталоге', async () => {
  const { user } = await makeLawyer('li-skills@test.uz');
  const skills = ['M&A', 'm&a', 'Переговоры', ...Array.from({ length: 20 }, (_, i) => `Навык ${i}`)];
  const saved = await request(app).patch('/api/lawyer/profile/draft').set('Authorization', `Bearer ${tokenFor(user)}`).send({ skills });
  expect(saved.status).toBe(200);
  const { LawyerProfile } = require('../src/models');
  const profile = await LawyerProfile.findOne({ where: { userId: user.id } });
  expect(profile.skills.slice(0, 3)).toEqual(['M&A', 'Переговоры', 'Навык 0']);
  expect(profile.skills).toHaveLength(15);
  // черновик возвращает профиль на проверку; публичный вид смотрим у одобренного юриста
  const { user: shown } = await makeLawyer('li-skills-shown@test.uz', { skills: ['M&A', 'Переговоры'] });
  const auth = `Bearer ${tokenFor(await makeClient('li-skills-client@test.uz'))}`;
  const one = await request(app).get(`/api/lawyers/${shown.id}`).set('Authorization', auth);
  expect(one.body.lawyer.profile.skills).toEqual(['M&A', 'Переговоры']);
  const list = await request(app).get('/api/lawyers').set('Authorization', auth);
  expect(list.body.lawyers.find((l) => l.id === shown.id).profile.skills).toEqual(['M&A', 'Переговоры']);
});
