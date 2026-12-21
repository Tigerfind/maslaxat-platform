const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, tokenFor, makeAdmin, makeClient, makeLawyer } = require('./helpers');

const { AIConversation, AIMessage, ClientCase, Consultation, Payment, SupportTicket, Subscription } = models;
let adminAuth;
const get = (auth, q = '') => request(app).get(`/api/admin/dashboard/kpi${q}`).set('Authorization', auth);

beforeAll(async () => {
  await resetDb();
  adminAuth = `Bearer ${tokenFor(await makeAdmin('kpi-admin@test.uz'))}`;
});

describe('админ: сводка «что горит» и путь клиента', () => {
  test('не админ получает 403', async () => {
    const c = await makeClient('kpi-nope@test.uz');
    expect((await get(`Bearer ${tokenFor(c)}`)).status).toBe(403);
  });

  test('считает людей по шагам, ждущие дела и подписки; заблокированных не считает; текстов нет', async () => {
    const { user: lawyer } = await makeLawyer('kpi-lawyer@test.uz');
    await makeLawyer('kpi-review@test.uz', { verificationStatus: 'pending_review' });
    const a = await makeClient('kpi-a@test.uz');
    const blocked = await makeClient('kpi-blocked@test.uz', { isActive: false });
    for (const u of [a, blocked]) {
      const talk = await AIConversation.create({ userId: u.id, title: 'Секретный вопрос' });
      await AIMessage.create({ conversationId: talk.id, text: 'СЕКРЕТНЫЙ ТЕКСТ', isUser: true });
    }
    await ClientCase.create({ clientId: a.id, title: 'Тайное дело', status: 'draft' });
    const old = await Consultation.create({ clientId: a.id, lawyerId: lawyer.id, question: 'q', status: 'pending', price: 100000 });
    await Consultation.update({ createdAt: new Date(Date.now() - 2 * 86400000) }, { where: { id: old.id }, silent: true });
    await Payment.create({ consultationId: old.id, userId: a.id, amount: 100000, provider: 'payme', status: 'paid', transactionId: 'kpi-1' });
    await SupportTicket.create({ userId: a.id, subject: 'Помогите', message: 'ТЕКСТ ОБРАЩЕНИЯ', status: 'open' });
    await Subscription.create({ userId: a.id, plan: 'pro', expiresAt: null, source: 'admin' });

    const res = await get(adminAuth, '?days=7');
    expect(res.status).toBe(200);
    expect(res.body.days).toBe(7);
    expect(res.body.funnel).toMatchObject({ asked: 1, dossier: 1, booked: 1, paid: 1, matter: 0 });
    expect(res.body.questions).toBe(2); // вопросы считаются все, люди — только активные
    expect(res.body.attention.lawyers.count).toBe(1);
    expect(res.body.attention.support.count).toBe(1);
    expect(res.body.attention.stale.count).toBe(1);
    expect(new Date(res.body.attention.stale.oldest).getTime()).toBeLessThan(Date.now() - 86400000);
    expect(res.body.subscriptions).toEqual([{ source: 'admin', plan: 'pro', count: 1 }]);

    const raw = JSON.stringify(res.body);
    for (const secret of ['СЕКРЕТНЫЙ', 'Тайное', 'ТЕКСТ ОБРАЩЕНИЯ', 'Секретный', 'kpi-a@']) expect(raw).not.toContain(secret);
  });

  test('неизвестный период — 30 дней', async () => {
    expect((await get(adminAuth, '?days=999')).body.days).toBe(30);
  });
});

describe('админ: ссылка сброса пароля вместо паролей', () => {
  test('выдаёт одноразовую ссылку на 30 минут, человек получает уведомление; ссылка впускает', async () => {
    const c = await makeClient('kpi-reset@test.uz');
    const res = await request(app).post(`/api/admin/users/${c.id}/reset-link`).set('Authorization', adminAuth);
    expect(res.status).toBe(200);
    const token = new URL(res.body.url).searchParams.get('token');
    expect(new Date(res.body.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(30 * 60 * 1000);
    expect(await models.Notification.count({ where: { userId: c.id, type: 'password_reset_link' } })).toBe(1);
    expect(JSON.stringify(res.body)).not.toMatch(/passw0rd|\$2[aby]\$/);

    const done = await request(app).post('/api/auth/reset-password').send({ token, password: 'new-pass-123' });
    expect(done.status).toBe(200);
    expect(done.body.token).toBeTruthy();
    const again = await request(app).post('/api/auth/reset-password').send({ token, password: 'other-pass-123' });
    expect(again.body.code).toBe('RESET_TOKEN_INVALID');
  });

  test('на админа ссылку не выдаёт, не админу — 403', async () => {
    const other = await makeAdmin('kpi-admin2@test.uz');
    expect((await request(app).post(`/api/admin/users/${other.id}/reset-link`).set('Authorization', adminAuth)).status).toBe(403);
    const c = await makeClient('kpi-reset2@test.uz');
    expect((await request(app).post(`/api/admin/users/${c.id}/reset-link`).set('Authorization', `Bearer ${tokenFor(c)}`)).status).toBe(403);
  });
});
