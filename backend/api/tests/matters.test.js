const request = require('supertest');
const { sequelize, models, resetDb, tokenFor, makeClient, makeLawyer } = require('./helpers');
const app = require('../src/server');
const { costNote, forecast } = require('../src/services/costForecast');

const { Consultation, ClientCase, Matter, TimeEntry, Payment, LawyerProfile } = models;
let client; let lawyer; let stranger; let consultation;

const as = (user) => ({
  get: (url) => request(app).get(`/api/matters${url}`).set('Authorization', `Bearer ${tokenFor(user)}`),
  post: (url, body = {}) => request(app).post(`/api/matters${url}`).set('Authorization', `Bearer ${tokenFor(user)}`).send(body),
  del: (url) => request(app).delete(`/api/matters${url}`).set('Authorization', `Bearer ${tokenFor(user)}`),
});
const one = async (user) => (await as(user).get('/')).body[0];
const offer = async (over = {}) => (await as(lawyer).post('/', {
  consultationId: consultation.id, title: 'Взыскание зарплаты', scope: 'Претензия и иск', rate: 200000, hoursFrom: 2, hoursTo: 4, ...over,
}));
const active = async () => { const { id } = (await offer()).body; await as(client).post(`/${id}/accept`); return id; };
const work = (id, minutes) => as(lawyer).post(`/${id}/entries`, { minutes, note: 'Составил претензию', startedAt: new Date().toISOString() });

beforeEach(async () => {
  await resetDb();
  client = await makeClient();
  stranger = await makeClient('other@test.uz');
  ({ user: lawyer } = await makeLawyer());
  consultation = await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Не платят зарплату', specialization: 'labor', status: 'completed', price: 100000 });
});
afterAll(() => sequelize.close());

test('часы идут только после согласия клиента, счёт оплачивается ровно один раз', async () => {
  const created = await offer();
  expect(created.status).toBe(200);
  const { id } = created.body;
  expect((await as(lawyer).post(`/${id}/start`)).status).toBe(409);
  expect((await as(lawyer).post(`/${id}/accept`)).status).toBe(404); // юрист не соглашается за клиента
  expect((await as(client).post(`/${id}/accept`)).status).toBe(200);

  // Своего дела у клиента не было: завели и связали с консультацией
  const matter = await Matter.findByPk(id);
  expect(matter.category).toBe('Трудовое право');
  expect((await ClientCase.findByPk(matter.clientCaseId)).clientId).toBe(client.id);

  await as(lawyer).post(`/${id}/start`);
  expect((await as(lawyer).post(`/${id}/start`)).body.code).toBe('TIMER_RUNNING');
  await TimeEntry.update({ startedAt: new Date(Date.now() - 45 * 60000 + 1000) }, { where: { matterId: id } });
  expect((await as(lawyer).post(`/${id}/stop`, { minutes: 60, note: 'x' })).status).toBe(400); // больше, чем прошло
  // Пауза в работу не входит: 45 минут прошло, из них 3 простояли раньше и 2 стоим сейчас
  await as(lawyer).post(`/${id}/pause`);
  expect((await one(lawyer)).running.pausedAt).toBeTruthy();
  await TimeEntry.update({ pausedAt: new Date(Date.now() - 2 * 60000), pausedSeconds: 180 }, { where: { matterId: id } });
  expect((await as(lawyer).post(`/${id}/stop`, { minutes: 41, note: 'x' })).status).toBe(400);
  expect((await as(lawyer).post(`/${id}/resume`)).status).toBe(200);
  expect((await one(lawyer)).running).toMatchObject({ pausedAt: null, pausedSeconds: 300 });
  // Пауза задним числом: время, пока юриста не было, не считается; раньше начала работы и в будущее уйти нельзя
  const pausedFrom = async (at) => {
    await as(lawyer).post(`/${id}/pause`, { at });
    const { pausedAt, startedAt } = (await one(lawyer)).running;
    await TimeEntry.update({ pausedAt: null }, { where: { matterId: id, minutes: null } });
    return { ago: Math.round((Date.now() - new Date(pausedAt)) / 60000), fromStart: Math.round((new Date(pausedAt) - new Date(startedAt)) / 1000) };
  };
  expect((await pausedFrom(new Date(Date.now() - 12 * 60000).toISOString())).ago).toBe(12);
  expect((await pausedFrom('2020-01-01')).fromStart).toBe(300);
  expect((await pausedFrom('2999-01-01')).ago).toBe(0);
  expect((await as(lawyer).post(`/${id}/stop`, { minutes: 45 })).status).toBe(400); // без пояснения
  expect((await as(lawyer).post(`/${id}/stop`, { minutes: 40, note: 'Изучил договор' })).status).toBe(200);
  expect((await work(id, 50)).status).toBe(200);
  expect((await one(client)).minutes).toBe(90);

  const invoice = (await as(lawyer).post(`/${id}/invoices`)).body.id;
  expect((await one(client)).invoices[0]).toMatchObject({ minutes: 90, amount: 300000, status: 'sent' });
  const overview = await request(app).get('/api/client/dashboard').set('Authorization', `Bearer ${tokenFor(client)}`);
  expect(overview.body.pendingPaymentsCount).toBe(1); // счёт по делу виден на обзоре как долг
  expect((await as(stranger).get(`/invoices/${invoice}`)).status).toBe(404);
  expect((await as(stranger).post(`/invoices/${invoice}/pay`)).status).toBe(404);
  const inInvoice = (await one(lawyer)).entries[0].id;
  expect((await as(lawyer).del(`/${id}/entries/${inInvoice}`)).status).toBe(409);

  const [a, b] = await Promise.all([as(client).post(`/invoices/${invoice}/pay`), as(client).post(`/invoices/${invoice}/pay`)]);
  expect([a.status, b.status]).toContain(200);
  expect(Number((await LawyerProfile.findOne({ where: { userId: lawyer.id } })).balance)).toBe(300000);
  expect(await Payment.count({ where: { status: 'paid' } })).toBe(1);
});

test('сверх потолка счёт не выставить без согласия клиента', async () => {
  const id = await active();
  await work(id, 5 * 60);
  expect((await as(lawyer).post(`/${id}/invoices`)).body.code).toBe('OVER_LIMIT');
  await as(lawyer).post(`/${id}/limit`, { hoursTo: 6, reason: 'Ответчик подал встречный иск' });
  expect((await as(lawyer).post(`/${id}/limit/accept`)).status).toBe(404);
  expect((await as(client).post(`/${id}/limit/accept`)).status).toBe(200);
  expect((await as(lawyer).post(`/${id}/invoices`)).status).toBe(200);
});

test('спор и отмена счёта возвращают часы в дело', async () => {
  const id = await active();
  await work(id, 60);
  const invoice = (await as(lawyer).post(`/${id}/invoices`)).body.id;
  expect((await as(client).post(`/invoices/${invoice}/dispute`, { reason: 'Звонок длился 20 минут' })).status).toBe(200);
  expect((await as(lawyer).post(`/invoices/${invoice}/cancel`)).status).toBe(200);
  expect((await one(lawyer)).unbilledMinutes).toBe(60);
  expect((await as(client).post(`/invoices/${invoice}/pay`)).status).toBe(409);
});

test('предложить дело можно только своему клиенту', async () => {
  const foreign = await Consultation.create({ clientId: stranger.id, lawyerId: (await makeLawyer('l2@test.uz')).user.id, question: 'q', status: 'completed' });
  expect((await offer({ consultationId: foreign.id })).status).toBe(404);
  await consultation.update({ status: 'pending' });
  expect((await offer()).status).toBe(404);
});

test('Payme проводит счёт через тот же вебхук, повтор денег не добавляет', async () => {
  const id = await active();
  await work(id, 60);
  const invoice = (await as(lawyer).post(`/${id}/invoices`)).body.id;
  process.env.PAYME_KEY = 'secret'; process.env.PAYME_MERCHANT_ID = 'merchant';
  try {
    const { checkoutUrl } = (await as(client).post(`/invoices/${invoice}/pay`)).body;
    expect(checkoutUrl).toMatch(/^https:\/\/checkout\.paycom\.uz\//);
    const payment = await Payment.findOne({ where: { invoiceId: invoice } });
    const rpc = async (method, params) => (await request(app).post('/api/payments/webhook')
      .set('Authorization', `Basic ${Buffer.from('Paycom:secret').toString('base64')}`).send({ id: 1, method, params })).body;
    const account = { consultation_id: payment.id };
    expect((await rpc('CheckPerformTransaction', { account, amount: 1 })).error.code).toBe(-31001);
    expect((await rpc('CheckPerformTransaction', { account, amount: 20000000 })).result.allow).toBe(true);
    expect((await rpc('CreateTransaction', { id: 'tx1', time: Date.now(), account, amount: 20000000 })).result.state).toBe(1);
    expect((await as(lawyer).post(`/invoices/${invoice}/cancel`)).status).toBe(409); // клиент уже платит
    expect((await rpc('PerformTransaction', { id: 'tx1' })).result.state).toBe(2);
    expect((await rpc('PerformTransaction', { id: 'tx1' })).result.state).toBe(2);
    expect((await rpc('CancelTransaction', { id: 'tx1', reason: 5 })).error.code).toBe(-31007);
    expect(Number((await LawyerProfile.findOne({ where: { userId: lawyer.id } })).balance)).toBe(200000);
  } finally { process.env.PAYME_KEY = ''; delete process.env.PAYME_MERCHANT_ID; }
});

test('прогноз: сначала оценка ИИ, с трёх похожих дел — факт; деньги считает код', async () => {
  const effort = { why: 'Нужен ли суд', stages: [{ name: 'Претензия', hoursFrom: 2, hoursTo: 1 }, { name: 'Иск', hoursFrom: 3, hoursTo: 6 }] };
  expect(await forecast({ category: 'Трудовое право', effort })).toMatchObject({ basis: 'ai', hoursFrom: 4, hoursTo: 8, moneyFrom: 400000, moneyTo: 800000 });
  for (const minutes of [600, 600, 660]) {
    const m = await Matter.create({ lawyerId: lawyer.id, clientId: client.id, consultationId: consultation.id, title: 't', category: 'Трудовое право', rate: 1000, hoursFrom: 1, hoursTo: 20, status: 'closed' });
    await TimeEntry.create({ matterId: m.id, lawyerId: lawyer.id, startedAt: new Date(), minutes });
  }
  expect(await forecast({ category: 'Трудовое право', effort })).toMatchObject({ basis: 'similar', similar: 3, hoursFrom: 10, hoursTo: 11 });
  const item = await ClientCase.create({ clientId: client.id, title: 'Дело', analysis: { category: 'Трудовое право', effort } });
  expect(await costNote(item)).toMatch(/10–11 ч, 1000000–1100000 сум[\s\S]*31 ч/);
});

test('материалы дела юрист видит только с согласия клиента и только пока дело активно', async () => {
  const id = await active();
  const other = (await makeLawyer('other-lawyer@test.uz')).user;
  expect((await as(lawyer).get(`/${id}/case`)).status).toBe(404); // клиент ещё не открыл
  expect((await as(lawyer).post(`/${id}/share`, { share: true })).status).toBe(404); // юрист не открывает сам себе
  expect((await as(client).post(`/${id}/share`, { share: true })).status).toBe(200);
  expect((await one(lawyer)).caseShared).toBe(true);
  expect((await one(lawyer)).caseWaitingSince).toBeTruthy(); // клиент открыл, юрист не смотрел

  const seen = await as(lawyer).get(`/${id}/case`);
  expect(seen.status).toBe(200);
  expect(seen.body).toMatchObject({ title: 'Взыскание зарплаты', documents: [], deadlines: [] });
  expect((await as(other).get(`/${id}/case`)).status).toBe(404);
  expect((await as(client).get(`/${id}/case`)).status).toBe(403);
  expect((await one(client)).caseSeenAt).toBeTruthy(); // клиент видит, что юрист открывал
  const events = (await models.CaseAuditEvent.findAll({ order: [['createdAt', 'ASC']] })).map((e) => e.eventType);
  expect(events).toEqual(expect.arrayContaining(['case_shared_with_lawyer', 'case_viewed_by_lawyer']));
  await as(lawyer).get(`/${id}/case`);
  expect(await models.Notification.count({ where: { userId: client.id, type: 'matter_case_seen' } })).toBe(1); // о первом просмотре — один раз
  expect((await as(client).post(`/${id}/nudge-case`)).status).toBe(409); // юрист уже смотрел
  await as(client).post(`/${id}/share`, { share: false });
  await as(client).post(`/${id}/share`, { share: true });
  expect((await as(client).post(`/${id}/nudge-case`)).status).toBe(409); // трёх дней не прошло
  await models.Matter.update({ caseSharedAt: new Date(Date.now() - 4 * 86400000) }, { where: { id } });
  await models.CaseAuditEvent.destroy({ where: { eventType: 'case_viewed_by_lawyer' } }); // прежние просмотры попали бы в эти четыре дня
  expect((await one(client)).canNudge).toBe(true);
  expect((await as(client).post(`/${id}/nudge-case`)).status).toBe(200);
  expect((await as(client).post(`/${id}/nudge-case`)).status).toBe(429); // раз в сутки
  expect(await models.Notification.count({ where: { userId: lawyer.id, type: 'matter_case_nudge' } })).toBe(1);
  await models.Matter.update({ caseSharedAt: new Date() }, { where: { id } });

  await as(client).post(`/${id}/share`, { share: false });
  expect((await as(lawyer).get(`/${id}/case`)).status).toBe(404);
  await as(client).post(`/${id}/share`, { share: true });
  await as(client).post(`/${id}/close`);
  expect((await as(lawyer).get(`/${id}/case`)).status).toBe(404); // работа закончена — доступ закрыт
});

test('после встречи клиент просит вести дело: только свою, раз в сутки', async () => {
  const body = { consultationId: consultation.id };
  expect((await as(stranger).post('/ask', body)).status).toBe(404);
  expect((await as(lawyer).post('/ask', body)).status).toBe(403);
  await consultation.update({ status: 'accepted' });
  expect((await as(client).post('/ask', body)).status).toBe(409);
  await consultation.update({ status: 'completed' });
  expect((await as(client).post('/ask', body)).status).toBe(200);
  expect((await as(client).post('/ask', body)).status).toBe(429);
  const told = await models.Notification.findAll({ where: { userId: lawyer.id, type: 'matter_ask' } });
  expect(told.map((n) => n.metadata.consultationId)).toEqual([consultation.id]);
});

test('стадию ставит юрист, сроки по открытому делу общие и напоминают обоим', async () => {
  const id = await active();
  const due = new Date(Date.now() + 10 * 86400000).toISOString();
  expect((await as(client).post(`/${id}/stage`, { stage: 'first' })).status).toBe(404); // клиент стадию не двигает
  expect((await as(lawyer).post(`/${id}/stage`, { stage: 'nowhere' })).status).toBe(400);
  expect((await as(lawyer).post(`/${id}/stage`, { stage: 'first' })).status).toBe(200);
  expect((await one(client)).stage).toBe('first');
  expect(await models.Notification.count({ where: { userId: client.id, type: 'matter_stage' } })).toBe(1);

  expect((await as(lawyer).post(`/${id}/deadlines`, { title: 'Подать иск', dueAt: due })).status).toBe(404); // дело не открыто
  await as(client).post(`/${id}/share`, { share: true });
  expect((await as(lawyer).post(`/${id}/deadlines`, { title: 'Подать иск', dueAt: '2020-01-01T10:00:00+05:00' })).status).toBe(400);
  const made = await as(lawyer).post(`/${id}/deadlines`, { title: 'Подать иск', dueAt: due });
  expect(made.status).toBe(200);
  const own = await models.CaseDeadline.create({ clientCaseId: (await Matter.findByPk(id)).clientCaseId, title: 'Забрать справку', dueAt: due });

  const seen = (await as(lawyer).get('/deadlines')).body;
  expect(seen.deadlines.map((d) => d.title).sort()).toEqual(['Забрать справку', 'Подать иск']);
  expect(seen.matters).toHaveLength(1);
  expect((await as(client).get('/deadlines')).status).toBe(403);

  // Напоминание уходит и клиенту, и юристу; повторный прогон не дублирует
  const { processDueReminders } = require('../src/services/deadlineReminderService');
  const later = new Date(Date.now() + 9.5 * 86400000);
  await processDueReminders(later);
  await processDueReminders(later);
  for (const user of [client, lawyer]) {
    expect(await models.Notification.count({ where: { userId: user.id, type: 'case_deadline', title: 'Напоминание о сроке' } })).toBe(2);
  }

  expect((await as(lawyer).del(`/${id}/deadlines/${own.id}`)).status).toBe(404); // срок клиента юрист не снимает
  expect((await as(lawyer).del(`/${id}/deadlines/${made.body.id}`)).status).toBe(200);
  await as(client).post(`/${id}/share`, { share: false });
  expect((await as(lawyer).get('/deadlines')).body.deadlines).toEqual([]);
});

test('в сроках юриста видны предстоящие консультации', async () => {
  await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Вопрос по аренде', specialization: 'civil', status: 'accepted', price: 100000, scheduledStartAt: new Date(Date.now() + 2 * 86400000) });
  const seen = (await as(lawyer).get('/deadlines')).body;
  expect(seen.consultations).toHaveLength(1); // завершённая из beforeEach в календарь не попадает
  expect(seen.consultations[0].client).toBe(client.name);
});

test('конфликт интересов: другая сторона — клиент юриста, в любом падеже', async () => {
  const other = await makeClient('karimova@test.uz');
  await other.update({ name: 'Азиза Каримова' });
  await client.update({ name: 'Рустам Алиев' });
  const theirs = await Consultation.create({ clientId: other.id, lawyerId: lawyer.id, question: 'Сосед Алиев Рустам залил квартиру и не платит', specialization: 'civil', status: 'completed', price: 100000 });
  await consultation.update({ question: 'Хочу взыскать долг с Каримовой Азизы по расписке' });

  const mine = (await as(lawyer).get(`/conflicts?consultationId=${consultation.id}`)).body;
  expect(mine.hits).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: 'opponentIsClient', name: 'Азиза Каримова' }), // в обращении назван другой клиент юриста
    expect.objectContaining({ kind: 'clientIsOpponent', name: 'Азиза Каримова' }), // а сам он назван в её обращении
  ]));
  expect((await as(lawyer).get(`/conflicts?consultationId=${theirs.id}&name=${encodeURIComponent('Алиеву Рустаму')}`)).body.hits.some((h) => h.kind === 'opponentIsClient' && h.name === 'Рустам Алиев')).toBe(true);
  expect((await as(lawyer).get(`/conflicts?name=${encodeURIComponent('Бахтиёр Усманов')}`)).body).toMatchObject({ hits: [], checked: 2 });
  expect((await as(client).get('/conflicts?name=x')).status).toBe(403);
  const stranger2 = (await makeLawyer('lawyer2@test.uz')).user;
  expect((await as(stranger2).get(`/conflicts?consultationId=${consultation.id}`)).status).toBe(404);
});

test('исход дела записывает юрист после закрытия, клиент его видит', async () => {
  const id = await active();
  expect((await as(lawyer).post(`/${id}/outcome`, { outcome: 'won' })).status).toBe(409); // дело ещё идёт
  await as(lawyer).post(`/${id}/close`);
  expect((await as(client).post(`/${id}/outcome`, { outcome: 'won' })).status).toBe(404);
  expect((await as(lawyer).post(`/${id}/outcome`, { outcome: 'great' })).status).toBe(400);
  expect((await as(lawyer).post(`/${id}/outcome`, { outcome: 'settled', note: 'Работодатель выплатил долг до суда' })).status).toBe(200);
  expect(await one(client)).toMatchObject({ outcome: 'settled', outcomeNote: 'Работодатель выплатил долг до суда' });
  expect(await models.Notification.count({ where: { userId: client.id, type: 'matter_outcome' } })).toBe(1);
});

test('клиент подтверждает итог один раз; в открытый профиль идут только подтверждённые и только с согласия юриста', async () => {
  const id = await active();
  await as(lawyer).post(`/${id}/close`);
  expect((await as(client).post(`/${id}/outcome/answer`, { agree: true })).status).toBe(409); // итога ещё нет
  await as(lawyer).post(`/${id}/outcome`, { outcome: 'won' });
  expect((await as(lawyer).post(`/${id}/outcome/answer`, { agree: true })).status).toBe(404);
  expect((await as(client).post(`/${id}/outcome/answer`, { agree: false })).status).toBe(200);
  expect((await as(client).post(`/${id}/outcome/answer`, { agree: true })).status).toBe(409);
  await as(lawyer).post(`/${id}/outcome`, { outcome: 'partly' }); // правка сбрасывает ответ
  expect((await one(client)).outcomeAnswer).toBeNull();
  await as(client).post(`/${id}/outcome/answer`, { agree: true });
  expect(await one(lawyer)).toMatchObject({ outcome: 'partly', outcomeAnswer: 'confirmed' });

  const matterService = require('../src/services/matterService');
  expect(await matterService.publicOutcomes(lawyer.id)).toBeNull(); // одного дела мало
  const row = (await models.Matter.findByPk(id)).toJSON(); delete row.id;
  await models.Matter.bulkCreate([1, 2, 3, 4].map(() => ({ ...row, outcome: 'won' })));
  await models.Matter.create({ ...row, outcome: 'lost', outcomeAnswer: 'disputed' });
  expect(await matterService.publicOutcomes(lawyer.id)).toMatchObject({ total: 5, won: 4, partly: 1, lost: 0 });
  const profile = () => request(app).get(`/api/lawyers/${lawyer.id}`).then((r) => r.body.lawyer?.profile?.outcomes);
  expect(await profile()).toBeNull(); // юрист не включал показ
  await models.LawyerProfile.update({ showOutcomes: true }, { where: { userId: lawyer.id } });
  expect(await profile()).toMatchObject({ total: 5, won: 4 });
});

test('конфликт интересов по телефону и ИНН', async () => {
  const other = await makeClient('inn@test.uz');
  await other.update({ name: 'Дильноза Юсупова', phone: '+998 90 123-45-67' });
  await Consultation.create({ clientId: other.id, lawyerId: lawyer.id, question: 'Спор с ООО, ИНН 305 111 222, не возвращают аванс', specialization: 'civil', status: 'completed', price: 100000 });
  const hits = async (name) => (await as(lawyer).get(`/conflicts?name=${encodeURIComponent(name)}`)).body.hits;
  expect(await hits('90 123 45 67')).toEqual([expect.objectContaining({ kind: 'opponentIsClient', name: 'Дильноза Юсупова' })]);
  expect(await hits('ИНН 305111222')).toEqual([expect.objectContaining({ kind: 'numberSeen', name: 'Дильноза Юсупова' })]);
  expect(await hits('305111223')).toEqual([]);
  expect(await hits('Yusupova Dilnoza')).toEqual([expect.objectContaining({ kind: 'opponentIsClient', name: 'Дильноза Юсупова' })]);
  expect(await hits('Yunusov Dilshod')).toEqual([]);
  await consultation.update({ question: 'Должник не отвечает, его телефон 998901234567' });
  expect((await as(lawyer).get(`/conflicts?consultationId=${consultation.id}`)).body.hits).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'opponentIsClient', name: 'Дильноза Юсупова' })]));
});

test('о 80 % потолка часов клиент и юрист узнают один раз', async () => {
  const id = await active(); // потолок 4 ч: черта 192 минуты
  const told = (user) => models.Notification.count({ where: { userId: user.id, type: 'matter_limit', title: 'Часы по делу подходят к потолку' } });
  await work(id, 180);
  expect(await told(client)).toBe(0);
  await work(id, 20);
  await work(id, 10);
  expect([await told(client), await told(lawyer)]).toEqual([1, 1]);
});

test('отчёт по клиенту: часы и деньги сходятся со счетами, чужого клиента юрист не видит', async () => {
  const id = await active();
  await work(id, 90);
  const invoice = (await as(lawyer).post(`/${id}/invoices`)).body.id;
  await work(id, 30);
  const report = await as(lawyer).get(`/clients/${client.id}/report`);
  expect(report.status).toBe(200);
  expect(report.body).toMatchObject({
    client: { name: client.name }, totals: { minutes: 120, unbilled: 100000, owed: 300000, paid: 0 },
    matters: [{ id, minutes: 120, unbilledMinutes: 30, hoursTo: 4 }], invoices: [{ id: invoice, amount: 300000, status: 'sent' }], meetings: { done: 1 },
  });
  expect((await as(lawyer).get(`/clients/${stranger.id}/report`)).status).toBe(404);
  expect((await as(client).get(`/clients/${client.id}/report`)).status).toBe(403);
  // Список клиентов: у каждого строка «что горит», клиент с долгом и спором стоит первым
  await Consultation.create({ clientId: stranger.id, lawyerId: lawyer.id, question: 'Вопрос про аренду', specialization: 'civil', status: 'completed', price: 100000 });
  await as(client).post(`/invoices/${invoice}/dispute`, { reason: 'Не согласна с часами: работа заняла меньше' });
  const overview = (await as(lawyer).get('/clients/overview')).body;
  expect(overview.map((c) => c.name)).toEqual([client.name, stranger.name]);
  expect(overview[0]).toMatchObject({ id: client.id, active: 1, unbilled: 100000, owed: 300000, disputed: true, sheets: 0, deadline: null });
  expect(overview[1]).toMatchObject({ active: 0, owed: 0, disputed: false });
  expect((await as(client).get('/clients/overview')).status).toBe(403);
});

test('отчёт за месяц, файл PDF клиенту и напоминание об оплате', async () => {
  const id = await active();
  await work(id, 90);
  await TimeEntry.create({ matterId: id, lawyerId: lawyer.id, startedAt: new Date('2020-03-10T10:00:00Z'), minutes: 60, note: 'Старая работа', manual: true });
  const month = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 7);
  const period = (await as(lawyer).get(`/clients/${client.id}/report?month=${month}`)).body.period;
  expect(period).toMatchObject({ month, minutes: 90, amount: 300000, issued: 0, paid: 0 });
  expect(period.entries.map((e) => e.note)).toEqual(['Составил претензию']);
  const old = await as(lawyer).get(`/clients/${client.id}/report?month=2020-03`);
  if (!old.body.period) throw new Error(JSON.stringify(old.body).slice(0, 600));
  expect(old.body.period).toMatchObject({ minutes: 60, amount: 200000 });
  expect((await as(lawyer).get(`/clients/${client.id}/report?month=${encodeURIComponent("март")}`)).status).toBe(400);

  // Настоящий PDF: скачивается юристом и уходит клиенту в документы и в переписку
  const file = await as(lawyer).get(`/clients/${client.id}/report.pdf?month=${month}`).responseType('blob');
  if (!String(file.headers['content-type']).includes('pdf')) throw new Error(file.body.toString());
  expect(file.body.subarray(0, 5).toString()).toBe('%PDF-');
  const sent = await as(lawyer).post(`/clients/${client.id}/report/send`, { month });
  expect(sent.body).toMatchObject({ chat: true });
  const stored = await models.Document.findByPk(sent.body.documentId);
  expect(stored).toMatchObject({ userId: client.id, type: 'PDF' });
  const docs = (await request(app).get('/api/documents').set('Authorization', `Bearer ${tokenFor(client)}`)).body;
  expect(docs.find((d) => d.id === stored.id).fromLawyer).toBe(lawyer.name); // у клиента файл помечен именем юриста
  await models.Document.create({ userId: client.id, name: 'свой.pdf', type: 'PDF', size: 1, path: 'x', status: 'pending' });
  expect((await request(app).get('/api/documents?fromLawyer=true').set('Authorization', `Bearer ${tokenFor(client)}`)).body.map((d) => d.id)).toEqual([stored.id]);
  expect((await as(lawyer).get('/clients/overview')).body.find((c) => c.id === client.id).reportSentAt).toBeTruthy();
  expect(require('fs').readFileSync(stored.path).subarray(0, 5).toString()).toBe('%PDF-'); // текст внутри под jest не читается, сверен вручную
  const thread = await Consultation.findOne({ where: { clientId: client.id, freeSource: 'matter' } }); // отчёт уходит в открытую переписку по делу
  expect(await models.Message.count({ where: { consultationId: thread.id, senderId: lawyer.id } })).toBe(1);
  expect((await as(lawyer).post(`/clients/${client.id}/report/send`, { month })).status).toBe(429);
  expect((await as(lawyer).get(`/clients/${client.id}/report?month=${month}`)).body.period.sentAt).toBeTruthy(); // юрист видит, что отчёт за месяц ушёл
  expect((await as(lawyer).post(`/clients/${stranger.id}/report/send`)).status).toBe(404);
  require('fs').unlinkSync(stored.path);

  // Напоминание об оплате: только когда счёт ждёт клиента, и не чаще раза в сутки
  expect((await as(lawyer).post(`/clients/${client.id}/remind-payment`)).status).toBe(409);
  const invoice = (await as(lawyer).post(`/${id}/invoices`)).body.id;
  expect((await as(lawyer).post(`/clients/${client.id}/remind-payment`)).body).toEqual({ amount: 500000, invoices: 1 });
  expect((await as(lawyer).get('/clients/overview')).body[0]).toMatchObject({ waiting: 500000, payReminded: true });
  expect((await as(lawyer).post(`/clients/${client.id}/remind-payment`)).status).toBe(429);
  expect(await models.Notification.count({ where: { userId: client.id, type: 'invoice', metadata: { by: lawyer.id, invoiceId: invoice } } })).toBe(1);
  expect((await as(client).post(`/clients/${client.id}/remind-payment`)).status).toBe(403);
});

test('клиент приходит по ссылке юриста: видит условия до входа, соглашается один раз, переписка и меню готовы', async () => {
  const link = (path = '') => request(app).get(`/api/matters/invites/link/${path}`);
  const terms = { clientName: 'Бобур Каримов', title: 'Развод и алименты', scope: 'Иск и суд', rate: 200000, hoursFrom: 2, hoursTo: 8 };
  expect((await as(client).post('/invites', terms)).status).toBe(403);
  expect((await as(lawyer).post('/invites', { ...terms, rate: 1 })).status).toBe(400);
  const { id, token } = (await as(lawyer).post('/invites', terms)).body;

  const seen = await link(token);
  expect(seen.body).toMatchObject({ title: terms.title, rate: 200000, hoursTo: 8, lawyer: { name: lawyer.name } });
  expect(JSON.stringify(seen.body)).not.toContain('Бобур'); // ссылку могли переслать
  expect((await link('net-takoi')).status).toBe(404);
  expect((await request(app).post(`/api/matters/invites/link/${token}/accept`)).status).toBe(401);
  expect((await as(lawyer).post(`/invites/link/${token}/accept`)).status).toBe(403);

  // чужое дело к приглашению не привязать
  const foreign = await ClientCase.create({ clientId: stranger.id, title: 'Чужое' });
  expect((await as(client).post(`/invites/link/${token}/accept`, { caseId: foreign.id })).status).toBe(404);

  const both = await Promise.all([as(client).post(`/invites/link/${token}/accept`), as(client).post(`/invites/link/${token}/accept`)]);
  expect(both.map((r) => r.status).sort()).toEqual([200, 410]);
  const { caseId, matterId } = both.find((r) => r.status === 200).body;
  expect((await link(token)).status).toBe(410);
  expect((await as(stranger).post(`/invites/link/${token}/accept`)).status).toBe(410);
  expect((await as(lawyer).del(`/invites/${id}`)).status).toBe(404); // принятое не отзывается
  expect((await one(client))).toMatchObject({ id: matterId, status: 'active', caseShared: false });

  // Чат открыт обеим сторонам, в меню дело лежит папкой
  const menu = (await as(client).get('/menu')).body;
  expect(menu.cases[0]).toMatchObject({ id: caseId, lawyer: lawyer.name, work: { status: 'active', hoursTo: 8 }, meeting: null, sheets: 0 });
  const chat = menu.cases[0].chat.id;
  const sent = await request(app).post(`/api/chat/${chat}/messages`).set('Authorization', `Bearer ${tokenFor(client)}`).send({ text: 'Здравствуйте' });
  expect(sent.status).toBeLessThan(300);
  const mine = (await as(lawyer).get('/menu')).body;
  expect(mine).toMatchObject({ invites: [], clients: [{ id: client.id, chat: { id: chat, unread: 1 }, matters: [{ id: matterId, shared: false }] }] });
  expect((await as(stranger).get('/menu')).body).toMatchObject({ meetings: [], offers: [] });

  // Отозванная ссылка не работает
  const second = (await as(lawyer).post('/invites', terms)).body;
  expect((await as(lawyer).del(`/invites/${second.id}`)).status).toBe(200);
  expect((await link(second.token)).status).toBe(410);
});

test('автоотчёт за прошлый месяц уходит клиенту один раз и только в первые дни месяца', async () => {
  const { sendMonthlyReports } = require('../src/services/reminderService');
  const id = await active();
  await TimeEntry.create({ matterId: id, lawyerId: lawyer.id, startedAt: new Date('2031-04-12T08:00:00Z'), minutes: 60, note: 'Подал иск', manual: true });
  const reports = () => models.Notification.findAll({ where: { userId: client.id, type: 'client_report' } });
  expect(await sendMonthlyReports(new Date('2031-05-10T06:00:00Z'))).toBe(0); // десятое число: поздно
  expect(await sendMonthlyReports(new Date('2031-06-01T06:00:00Z'))).toBe(0); // в мае работ не было
  expect(await sendMonthlyReports(new Date('2031-05-01T06:00:00Z'))).toBe(1);
  const [told] = await reports();
  expect(told.metadata).toMatchObject({ auto: '2031-04', by: lawyer.id });
  const stored = await models.Document.findByPk(told.metadata.documentId);
  expect(stored).toMatchObject({ userId: client.id, type: 'PDF' });
  require('fs').unlinkSync(stored.path);
  expect(await models.Notification.count({ where: { userId: lawyer.id, type: 'client_report_sent' } })).toBe(1);
  // План на следующий месяц: назначенная встреча попадает в отчёт за апрель
  await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Подготовка к заседанию', specialization: 'labor', status: 'accepted', price: 100000, scheduledStartAt: new Date('2031-05-14T09:00:00Z') });
  expect((await as(lawyer).get(`/clients/${client.id}/report?month=2031-04`)).body.period.plan).toMatchObject({ month: '2031-05', deadlines: [], meetings: ['2031-05-14T09:00:00.000Z'] });
  // Юрист выключил автоотчёт: следующий месяц клиенту не уходит
  await TimeEntry.create({ matterId: id, lawyerId: lawyer.id, startedAt: new Date('2031-05-12T08:00:00Z'), minutes: 30, note: 'Заседание', manual: true });
  await LawyerProfile.update({ autoReports: false }, { where: { userId: lawyer.id } });
  expect(await sendMonthlyReports(new Date('2031-06-01T06:00:00Z'))).toBe(0);
  // Повтор на следующий день (и после перезапуска сервера) второй файл не шлёт
  jest.resetModules();
  expect(await require('../src/services/reminderService').sendMonthlyReports(new Date('2031-05-02T06:00:00Z'))).toBe(0);
  expect((await reports()).length).toBe(1);
});

test('беседу с ИИ стирает только её хозяин; уведомление о счёте несёт сумму для кнопки «Оплатить»', async () => {
  const { AIConversation, AIMessage } = models;
  const talk = await AIConversation.create({ userId: client.id, title: 'Не платят зарплату' });
  await AIMessage.create({ conversationId: talk.id, text: 'Что делать?', isUser: true });
  const legalCase = await ClientCase.create({ clientId: client.id, title: 'Зарплата', description: 'Не платят два месяца', conversationId: talk.id });
  const del = (user) => request(app).delete(`/api/client/ai-chat/conversations/${talk.id}`).set('Authorization', `Bearer ${tokenFor(user)}`);
  expect((await del(stranger)).status).toBe(404);
  expect(await AIMessage.count({ where: { conversationId: talk.id } })).toBe(1);
  expect((await del(client)).status).toBe(200);
  expect([await AIConversation.count({ where: { id: talk.id } }), await AIMessage.count({ where: { conversationId: talk.id } })]).toEqual([0, 0]);
  expect((await legalCase.reload()).conversationId).toBeNull();
  expect((await del(client)).status).toBe(404);
  // «Удалить все»: стирает только свои беседы
  await AIConversation.bulkCreate([{ userId: client.id, title: 'Первая' }, { userId: client.id, title: 'Вторая' }, { userId: stranger.id, title: 'Чужая' }]);
  const all = (user) => request(app).delete('/api/client/ai-chat/conversations').set('Authorization', `Bearer ${tokenFor(user)}`);
  expect((await all(client)).body).toEqual({ deleted: 2 });
  expect([await AIConversation.count({ where: { userId: client.id } }), await AIConversation.count({ where: { userId: stranger.id } })]).toEqual([0, 1]);

  const id = await active();
  await work(id, 60);
  const invoice = (await as(lawyer).post(`/${id}/invoices`)).body.id;
  const note = await models.Notification.findOne({ where: { userId: client.id, type: 'invoice' } });
  expect(note.metadata).toMatchObject({ invoiceId: invoice, pay: 200000 });
  expect((await as(client).post(`/invoices/${invoice}/pay`)).body).toEqual({ paid: true });
  expect((await note.reload()).metadata.pay).toBeUndefined();
});

test('предпросмотр автоотчёта, срок хранения бесед и «план видел»', async () => {
  const { previewMonthlyReports, purgeOldChats } = require('../src/services/reminderService');
  const { AIConversation, AIMessage, Notification, User } = models;
  const id = await active();
  await work(id, 45);
  // Предпросмотр: кому и сколько уйдёт первого числа; с 28-го юрист получает одно уведомление
  const preview = (await as(lawyer).get('/clients/auto-preview')).body;
  expect(preview).toMatchObject({ on: true, clients: [{ id: client.id, minutes: 45 }] });
  const d28 = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 28, 6));
  const early = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 10, 6));
  expect(await previewMonthlyReports(early)).toBe(0);
  if (d28.getTime() >= Date.now() - 864e5 * 31) {
    await TimeEntry.update({ startedAt: new Date(d28.getTime() - 864e5) }, { where: { matterId: id } });
    expect([await previewMonthlyReports(d28), await previewMonthlyReports(d28)]).toEqual([1, 0]);
  }
  await LawyerProfile.update({ autoReports: false }, { where: { userId: lawyer.id } });
  expect((await as(lawyer).get('/clients/auto-preview')).body).toMatchObject({ on: false, clients: [] });

  // Срок хранения: принимается только 0/30/90; старая беседа стирается, свежая и привязанная к делу — нет
  const settings = (body) => request(app).put('/api/users/settings').set('Authorization', `Bearer ${tokenFor(client)}`).send({ settings: body });
  expect((await settings({ aiRetentionDays: 7 })).status).toBe(400);
  expect((await settings({ aiRetentionDays: 30 })).status).toBe(200);
  const [old, fresh, tied] = await AIConversation.bulkCreate([{ userId: client.id, title: 'Старая' }, { userId: client.id, title: 'Свежая' }, { userId: client.id, title: 'По делу' }]);
  await AIMessage.bulkCreate([{ conversationId: old.id, text: 'Вопрос', isUser: true }, { conversationId: fresh.id, text: 'Вопрос', isUser: true }, { conversationId: tied.id, text: 'Вопрос', isUser: true }]);
  await ClientCase.create({ clientId: client.id, title: 'Дело', description: 'Описание дела клиента', conversationId: tied.id });
  const later = new Date(Date.now() + 40 * 864e5);
  await AIMessage.create({ conversationId: fresh.id, text: 'Ещё вопрос', isUser: true, createdAt: new Date(later.getTime() - 864e5) });
  // Предупреждение перед выбором срока: сейчас стирать нечего, а беседа месячной давности попала бы под 30 дней
  const stale = (days) => request(app).get(`/api/client/ai-chat/stale?days=${days}`).set('Authorization', `Bearer ${tokenFor(client)}`);
  expect((await stale(30)).body).toEqual({ count: 0 });
  expect((await stale(7)).status).toBe(400);
  expect((await require('../src/services/reminderService').staleChats(client.id, 30, later)).length).toBe(1);
  expect(await purgeOldChats(later)).toBe(1);
  expect((await AIConversation.findAll({ where: { userId: client.id } })).map((c) => c.title).sort()).toEqual(['По делу', 'Свежая']);
  expect((await User.findByPk(stranger.id)).settings.aiRetentionDays).toBeUndefined();

  // План: уведомление об отчёте несёт пункты плана, клиент отмечает один раз, юрист видит отметку в отчёте
  await LawyerProfile.update({ autoReports: true }, { where: { userId: lawyer.id } });
  const month = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 7);
  const nextMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 10, 6));
  await Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Подготовка к заседанию', specialization: 'labor', status: 'accepted', price: 100000, scheduledStartAt: nextMonth });
  const sent = (await as(lawyer).post(`/clients/${client.id}/report/send`, { month })).body;
  require('fs').unlinkSync((await models.Document.findByPk(sent.documentId)).path);
  const note = await Notification.findOne({ where: { userId: client.id, type: 'client_report' } });
  expect(note.metadata.plan.items).toMatchObject([{ title: 'Встреча с юристом', at: nextMonth.toISOString() }]);
  expect(note.metadata.chatId).toBeTruthy(); // для кнопки «Есть вопрос по плану»
  expect((await as(stranger).post(`/plans/${note.id}/seen`)).status).toBe(404);
  const first = (await as(client).post(`/plans/${note.id}/seen`)).body.seenAt;
  expect((await as(client).post(`/plans/${note.id}/seen`)).body.seenAt).toBe(first);
  expect(await Notification.count({ where: { userId: lawyer.id, type: 'client_plan_seen' } })).toBe(1);
  const seenPlan = (await as(lawyer).get(`/clients/${client.id}/report?month=${month}`)).body.period.plan;
  expect(seenPlan).toMatchObject({ seenAt: first, cant: [] });
  // «Не смогу в этот день»: по конкретной встрече, один раз, юрист узнаёт
  const meeting = note.metadata.plan.items[0].consultationId;
  expect((await as(client).post(`/plans/${note.id}/cant`, { consultationId: consultation.id })).status).toBe(404); // встречи нет в плане
  expect((await as(client).post(`/plans/${note.id}/cant`, { consultationId: meeting })).body).toEqual({ cant: true });
  await as(client).post(`/plans/${note.id}/cant`, { consultationId: meeting });
  expect(await Notification.count({ where: { userId: lawyer.id, type: 'client_cant' } })).toBe(1);
  expect((await as(lawyer).get(`/clients/${client.id}/report?month=${month}`)).body.period.plan.cant).toEqual([meeting]);
});

test('запись, снятая с отчёта, не идёт в файл клиенту, но остаётся в деле и на экране юриста', async () => {
  const id = await active();
  await work(id, 60);
  await work(id, 30);
  const month = new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 7);
  const entry = (await one(lawyer)).entries[0];
  expect((await as(client).post(`/${id}/entries/${entry.id}/report`, { off: true })).status).toBe(403);
  expect((await as(lawyer).post(`/${id}/entries/${entry.id}/report`, { off: true, reason: 'internal' })).body).toEqual({ offReport: true, offReason: 'internal' });
  const screen = (await as(lawyer).get(`/clients/${client.id}/report?month=${month}`)).body.period;
  expect(screen.entries.map((e) => e.offReport).sort()).toEqual([false, true]);
  expect(screen.entries.find((e) => e.offReport).offReason).toBe('internal');
  const file = (await require('../src/services/matterService').reportFile(lawyer, client.id, month)).report.period;
  expect(file.entries.length).toBe(1);
  expect(file.minutes).toBe(90 - entry.minutes);
  // Клиент видит запись в деле, но без пометки юриста
  const mine = (await one(client)).entries;
  expect(mine.length).toBe(2);
  expect(mine.every((e) => !('offReport' in e) && !('offReason' in e))).toBe(true);
});

test('доску дела чертят юрист и клиент; чужой не может; нить только между листами, повисшая снимается; старая версия не затирает новую', async () => {
  const id = await active();
  await as(client).post(`/${id}/share`, { share: true });
  const { clientCaseId } = await Matter.findByPk(id);
  await ClientCase.update({ analysis: { chain: [{ id: 'e1', title: 'Договор' }] } }, { where: { id: clientCaseId } });
  const put = (user, url, body) => request(app).put(url).set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
  const sheet = { id: 'u1', title: 'Звонок директору', text: 'Обещал заплатить до пятницы' };

  const drawn = await put(lawyer, `/api/matters/${id}/case/board`, { rev: 0, sheets: [sheet], links: [{ from: 'e1', to: 'u1' }] });
  expect(drawn.status).toBe(200);
  expect(drawn.body).toMatchObject({ rev: 1, sheets: [{ id: 'u1', by: 'lawyer' }], links: [{ from: 'e1', to: 'u1', by: 'lawyer' }] });
  expect((await as(lawyer).get(`/${id}/case`)).body.analysis.board).toBeUndefined();
  expect((await as(lawyer).get(`/${id}/case`)).body.board.rev).toBe(1);
  // меню клиента: на доске дела лист разбора и начерченный юристом
  expect((await as(client).get('/menu')).body.cases.find((c) => c.id === clientCaseId).sheets).toBe(2);

  expect((await put(lawyer, `/api/matters/${id}/case/board`, { rev: 0, sheets: [] })).status).toBe(409); // устаревшая версия
  expect((await put(stranger, `/api/client/cases/${clientCaseId}/board`, { rev: 1, sheets: [] })).status).toBe(404);
  expect((await put((await makeLawyer('board-other@test.uz')).user, `/api/matters/${id}/case/board`, { rev: 1 })).status).toBe(404);

  const mine = await put(client, `/api/client/cases/${clientCaseId}/board`, { rev: 1, sheets: [sheet, { id: 'u2', title: 'Мой чек', kind: 'person', role: 'учредитель, 60%' }], links: [{ from: 'e1', to: 'u1' }, { from: 'u2', to: 'u1' }] });
  expect(mine.status).toBe(200);
  expect(mine.body.sheets.map((s) => s.by)).toEqual(['lawyer', 'client']); // подпись старого листа не меняется
  expect(mine.body.sheets[1]).toMatchObject({ kind: 'person', role: 'учредитель, 60%' });
  expect(mine.body.sheets[0].role).toBeUndefined();
  expect(mine.body.links.map((l) => l.by)).toEqual(['lawyer', 'client']);

  // Отметки на нитях ИИ: «связь верна» / «неверна»; на нить, которой ИИ не проводил, — 400; подпись старой отметки не меняется
  await ClientCase.update({ analysis: { chain: [{ id: 'e1', title: 'Договор', from: [] }, { id: 'e2', title: 'Накладная', from: [{ id: 'e1', why: 'поставка' }] }, { id: 'e3', title: 'Претензия', from: [{ id: 'e2', why: '' }] }] } }, { where: { id: clientCaseId } });
  const keep = { sheets: mine.body.sheets, links: mine.body.links };
  const ok = await put(lawyer, `/api/matters/${id}/case/board`, { rev: 2, ...keep, marks: [{ from: 'e1', to: 'e2', ok: true }] });
  expect(ok.status).toBe(200);
  expect(ok.body.marks).toEqual([{ from: 'e1', to: 'e2', ok: true, by: 'lawyer' }]);
  const both = await put(client, `/api/client/cases/${clientCaseId}/board`, { rev: 3, ...keep, marks: [{ from: 'e1', to: 'e2', ok: true }, { from: 'e2', to: 'e3', ok: false }] });
  expect(both.body.marks).toEqual([{ from: 'e1', to: 'e2', ok: true, by: 'lawyer' }, { from: 'e2', to: 'e3', ok: false, by: 'client' }]);
  expect((await put(lawyer, `/api/matters/${id}/case/board`, { rev: 4, ...keep, marks: [{ from: 'e1', to: 'e2', ok: 'да' }] })).status).toBe(400);
  // Новый разбор убрал лист или нить: доска сохраняется, повисшее снимается молча
  const stale = await put(lawyer, `/api/matters/${id}/case/board`, { rev: 4, sheets: keep.sheets, links: [...keep.links, { from: 'e1', to: 'nope' }], marks: [{ from: 'e1', to: 'e3', ok: true }] });
  expect(stale.status).toBe(200);
  expect(stale.body).toMatchObject({ rev: 5, marks: [] });
  expect(stale.body.links).toHaveLength(2);
});

test('видеозвонок: таймер встаёт, звонок пишется отдельно, за день время не двоится', async () => {
  const { callStarted, callEnded } = require('../src/services/matterService');
  const { Notification } = models;
  const now = Date.now();
  const ago = (min) => new Date(now - min * 60000);
  const a = await active(); // дело клиента
  const other = await Consultation.create({ clientId: stranger.id, lawyerId: lawyer.id, question: 'Аренда', specialization: 'labor', status: 'completed', price: 100000 });
  const { id: b } = (await offer({ consultationId: other.id, title: 'Аренда склада' })).body;
  await as(stranger).post(`/${b}/accept`);
  const call = (clientId, over = {}) => Consultation.create({ clientId, lawyerId: lawyer.id, question: 'Звонок', specialization: 'labor', type: 'video', status: 'in_progress', price: 0, isFree: true, ...over });

  // Работа по делу А с 60 минут назад, в 40 минут назад звонит другой клиент
  await as(lawyer).post(`/${a}/start`);
  await TimeEntry.update({ startedAt: ago(60) }, { where: { matterId: a } });
  const c1 = await call(stranger.id);
  await callStarted(c1.id, ago(40));
  await callStarted(c1.id, ago(39)); // второй конец о том же разговоре
  expect((await as(lawyer).post(`/${a}/resume`)).body.code).toBe('CALL_LIVE');
  expect((await as(lawyer).post(`/${b}/start`)).body.code).toBe('CALL_LIVE'); // и новый таймер во время звонка не начать
  await callEnded(c1.id, ago(22));
  expect(await callEnded(c1.id, ago(21))).toBeNull(); // второй конец: уже записано
  const note = await Notification.findOne({ where: { userId: lawyer.id, type: 'call_time' } });
  expect(note.title).toBe(`Звонок 18 мин записан в дело клиента: ${stranger.name}`);
  expect(note.metadata.resume.matterId).toBe(a);
  // Таймер стоит с первой минуты звонка и до конца звонка не может пойти: отрезки не пересекаются
  const paused = await TimeEntry.findOne({ where: { matterId: a, minutes: null } });
  const callRow = await TimeEntry.findOne({ where: { consultationId: c1.id } });
  expect(+paused.pausedAt).toBe(+callRow.startedAt);
  expect(+callRow.startedAt + callRow.minutes * 60000).toBeLessThanOrEqual(Date.now()); // продолжить можно только сейчас, звонок уже кончился
  expect((await as(lawyer).post(`/${a}/resume`)).status).toBe(200);
  await as(lawyer).post(`/${a}/stop`, { note: 'Иск' });

  // Тот же клиент: таймер по его же делу тоже встаёт, звонок — своя запись в этом деле
  await as(lawyer).post(`/${a}/start`);
  await TimeEntry.update({ startedAt: ago(20) }, { where: { matterId: a, minutes: null } });
  const c2 = await call(client.id);
  await callStarted(c2.id, ago(15));
  await callEnded(c2.id, ago(5));
  await as(lawyer).post(`/${a}/resume`);
  await as(lawyer).post(`/${a}/stop`, { note: 'Отзыв' });
  // Расшифровка этого разговора не предлагает занести его в часы второй раз
  await models.CallTranscript.create({ consultationId: c2.id, status: 'ready', askedBy: lawyer.id, startedAt: ago(14) });
  expect((await require('../src/services/callTranscript').get(lawyer, c2.id)).billTo).toBeNull();

  // Платная консультация оплачена отдельно: таймер встаёт, но в часы она не идёт
  const c3 = await call(client.id, { isFree: false, price: 150000 });
  await callStarted(c3.id, ago(4));
  await callEnded(c3.id, ago(2));
  const paidRow = await TimeEntry.findOne({ where: { consultationId: c3.id } });
  expect([paidRow.minutes, paidRow.paidApart]).toEqual([2, true]); // видна в деле, отмечена
  expect((await Notification.findOne({ where: { userId: lawyer.id, type: 'call_time', metadata: { consultationId: c3.id } } })).message).toMatch(/в счёт не входит: консультация оплачена отдельно/);

  // Работа и звонки идут друг за другом: за 60 минут на часах — 20 работы, 18 звонка, 5 работы, 10 звонка
  // (таймер округляет начатую минуту вверх, отсюда «до 21» и «до 6»)
  const rows = await TimeEntry.findAll({ where: { lawyerId: lawyer.id, paidApart: false }, order: [['startedAt', 'ASC']] });
  expect(rows.map((e) => Boolean(e.consultationId))).toEqual([false, true, false, true]);
  const [w1, call1, w2, call2] = rows.map((e) => e.minutes);
  expect([call1, call2]).toEqual([18, 10]);
  expect(w1 >= 20 && w1 <= 21 && w2 >= 5 && w2 <= 6).toBe(true);
  expect(w1 + call1 + w2 + call2).toBeLessThanOrEqual(55);
  const mine = (await as(lawyer).get('/')).body.find((m) => m.id === a);
  expect(mine.entries.filter((e) => e.call && !e.paidApart)).toHaveLength(1); // у дела А — звонок того же клиента
  expect([mine.minutes, mine.paidMinutes]).toEqual([rows.filter((e) => e.matterId === a).reduce((s, e) => s + e.minutes, 0) + paidRow.minutes, paidRow.minutes]); // платный звонок в часах дела есть
  expect((await as(lawyer).post(`/${a}/invoices`)).status).toBe(200);
  expect(await TimeEntry.count({ where: { consultationId: c3.id, invoiceId: { [require('sequelize').Op.ne]: null } } })).toBe(0); // и в счёт тоже

  // Конца звонка сервер не увидел (перезапуск): давнее начало не тянется в следующий звонок
  const c4 = await call(client.id);
  await c4.update({ callLiveAt: ago(300) });
  await callStarted(c4.id, ago(1));
  await callEnded(c4.id, new Date(now));
  expect((await TimeEntry.findOne({ where: { consultationId: c4.id } })).minutes).toBe(1);
});

test('платная консультация в часах дела и отчёте, но не в счёте; потолок в часах она занимает', async () => {
  const { callStarted, callEnded, clientReport } = require('../src/services/matterService');
  const now = Date.now();
  const ago = (min) => new Date(now - min * 60000);
  const a = await active(); // 200 000 сум в час, потолок 4 ч
  await work(a, 30);
  const call = (over) => Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Звонок', specialization: 'labor', type: 'video', status: 'in_progress', ...over });
  const free = await call({ price: 0, isFree: true });
  await callStarted(free.id, ago(50));
  await callEnded(free.id, ago(40));
  const paid = await call({ price: 150000, isFree: false });
  await callStarted(paid.id, ago(30));
  await callEnded(paid.id, ago(10));

  // Часы — все три записи; к счёту — работа и бесплатный звонок
  const m = (await as(lawyer).get('/')).body.find((x) => x.id === a);
  expect([m.minutes, m.paidMinutes, m.unbilledMinutes]).toEqual([60, 20, 40]);
  const month = new Date(now + 5 * 3600000).toISOString().slice(0, 7);
  const { period } = await clientReport(lawyer, client.id, month);
  expect([period.minutes, period.amount]).toEqual([60, Math.round((40 * 200000) / 60)]);
  expect(period.entries.find((e) => e.paidApart)).toMatchObject({ minutes: 20, amount: 0, call: true });

  // Потолок в часах: платная консультация его тратит, хоть в счёт и не идёт
  await TimeEntry.update({ minutes: 210 }, { where: { consultationId: paid.id } });
  expect((await as(lawyer).post(`/${a}/invoices`)).body.code).toBe('OVER_LIMIT'); // 40 + 210 > 240
  await TimeEntry.update({ minutes: 20 }, { where: { consultationId: paid.id } });
  const invoice = await models.Invoice.findByPk((await as(lawyer).post(`/${a}/invoices`)).body.id);
  expect([invoice.minutes, invoice.amount]).toEqual([40, Math.round((40 * 200000) / 60)]);
  expect((await TimeEntry.findOne({ where: { consultationId: paid.id } })).invoiceId).toBeNull();
});

test('своя доска юриста у любого дела: без материалов клиента, клиент и чужой юрист её не трогают', async () => {
  const id = await active(); // материалы клиент не открывал
  const put = (user, body) => request(app).put(`/api/matters/${id}/board`).set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
  const empty = await as(lawyer).get(`/${id}/board`);
  expect(empty.status).toBe(200);
  expect([empty.body.caseShared, empty.body.board]).toEqual([false, {}]);
  const saved = await put(lawyer, { rev: 0, sheets: [{ id: 'u1', title: 'Договор поставки' }, { id: 'u2', title: 'ООО «Сириус»', kind: 'company', side: 'theirs' }], links: [{ from: 'u2', to: 'u1' }] });
  expect(saved.status).toBe(200);
  expect(saved.body.rev).toBe(1);
  expect(saved.body.sheets.map((s) => s.by)).toEqual(['lawyer', 'lawyer']);
  expect((await as(lawyer).get(`/${id}/board`)).body.board.links).toEqual([{ from: 'u2', to: 'u1', by: 'lawyer' }]);
  expect((await put(lawyer, { rev: 0, sheets: [] })).status).toBe(409); // устаревшая версия не затирает
  expect((await put(lawyer, { rev: 1, marks: [{ from: 'u2', to: 'u1', ok: 'да' }] })).status).toBe(400);
  expect((await put(client, { rev: 1, sheets: [] })).status).toBe(403);
  expect((await put((await makeLawyer('own-board@test.uz')).user, { rev: 1, sheets: [] })).status).toBe(404);
  expect((await request(app).get(`/api/matters/${id}/board`).set('Authorization', `Bearer ${tokenFor(client)}`)).status).toBe(403);
});

test('доска юриста: перенос из доски клиента без дублей, PDF, вопрос без листов отклоняется', async () => {
  const id = await active();
  const post = (url) => request(app).post(`/api/matters/${id}${url}`).set('Authorization', `Bearer ${tokenFor(lawyer)}`).send({ question: 'Кто должен?' });
  expect((await post('/board/import')).status).toBe(409); // материалы закрыты
  expect((await request(app).get(`/api/matters/${id}/board.pdf`).set('Authorization', `Bearer ${tokenFor(lawyer)}`)).status).toBe(404); // пустая доска
  expect((await post('/board/ask')).status).toBe(409); // спрашивать не по чему
  await as(client).post(`/${id}/share`, { share: true });
  const { clientCaseId } = await Matter.findByPk(id);
  await ClientCase.update({
    analysis: { chain: [{ id: 'e1', title: 'Договор аренды', date: '01.03.2026' }, { id: 'e2', title: 'Просрочка', from: [{ id: 'e1' }] }], parties: [{ id: 'p1', kind: 'company', name: 'ООО «Сириус»', side: 'theirs', ties: [{ to: 'e1' }] }] },
    board: { rev: 1, sheets: [{ id: 'u1', title: 'Звонок директору', by: 'client' }], links: [{ from: 'u1', to: 'e2', by: 'client' }] },
  }, { where: { id: clientCaseId } });
  const first = await post('/board/import');
  expect(first.status).toBe(200);
  expect(first.body.added).toBe(4);
  expect(first.body.board.sheets.map((s) => s.title)).toEqual(['ООО «Сириус»', 'Договор аренды', 'Просрочка', 'Звонок директору']);
  expect(first.body.board.links).toHaveLength(3);
  const again = await post('/board/import');
  expect([again.body.added, again.body.board.sheets.length, again.body.board.links.length]).toEqual([0, 4, 3]);
  const pdf = await request(app).get(`/api/matters/${id}/board.pdf`).set('Authorization', `Bearer ${tokenFor(lawyer)}`).buffer(true).parse((res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); });
  expect(pdf.status).toBe(200);
  expect(pdf.body.slice(0, 4).toString()).toBe('%PDF');
  expect((await request(app).post(`/api/matters/${id}/board/import`).set('Authorization', `Bearer ${tokenFor(client)}`)).status).toBe(403);
});
