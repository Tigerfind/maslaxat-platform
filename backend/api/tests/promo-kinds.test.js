const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, tokenFor, makeAdmin, makeClient, makeLawyer } = require('./helpers');
const { reserveAi, FREE_LIMIT } = require('../src/middleware/aiLimit');
const { validatePromo, reservePromo, generateCode, ALPHABET } = require('../src/services/promoService');

const { Promo, Subscription, AdminEvent, User } = models;
let admin; let adminAuth;
const as = (u) => `Bearer ${tokenFor(u)}`;
const createPromo = (body) => request(app).post('/api/admin/promos').set('Authorization', adminAuth).send(body);
const redeem = (u, code) => request(app).post('/api/subscriptions/redeem').set('Authorization', as(u)).send({ code });

beforeAll(async () => {
  await resetDb();
  admin = await makeAdmin('kinds-admin@test.uz');
  adminAuth = as(admin);
});

describe('промокоды: виды, для кого, журнал', () => {
  test('«+5 вопросов elex»: запас тратится после дневных и возвращается при неудаче', async () => {
    const res = await createPromo({ code: 'ELEX5', preset: 'ai', aiCredits: 5 });
    expect(res.status).toBe(201);
    expect(res.body.kind).toBe('ai');
    const c = await makeClient('kinds-ai@test.uz');
    const r = await redeem(c, 'elex5');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ kind: 'ai', aiCredits: 5, aiBonus: 5 });
    expect((await redeem(c, 'ELEX5')).status).toBe(409); // второй раз нельзя

    for (let i = 0; i < FREE_LIMIT; i += 1) expect((await reserveAi(c.id)).ok).toBe(true);
    const fromBonus = await reserveAi(c.id);
    expect(fromBonus.ok).toBe(true);
    expect((await Subscription.findOne({ where: { userId: c.id } })).aiBonus).toBe(4);
    await fromBonus.refund(); // ответ не удался — вопрос вернулся в запас
    expect((await Subscription.findOne({ where: { userId: c.id } })).aiBonus).toBe(5);

    const my = await request(app).get('/api/subscriptions/my').set('Authorization', as(c));
    expect(my.body.aiBonus).toBe(5);
    expect(my.body.plan).toBe('free');
  });

  test('код на вопросы не даёт скидку при записи и не тратится там', async () => {
    const p = await Promo.findOne({ where: { code: 'ELEX5' } });
    expect((await validatePromo('ELEX5', 200000)).reason).toBe('notDiscount');
    const r = await Promo.sequelize.transaction((t) => reservePromo('ELEX5', 200000, t));
    expect(r.valid).toBe(false);
    expect((await p.reload()).usedCount).toBe(1);
  });

  test('код «для юристов» клиенту не подходит, юристу подходит', async () => {
    await createPromo({ code: 'LAWPRO', preset: 'days', plan: 'pro', planDays: 30, audience: 'lawyer' });
    const c = await makeClient('kinds-aud-c@test.uz');
    const { user: l } = await makeLawyer('kinds-aud-l@test.uz');
    const rc = await redeem(c, 'LAWPRO');
    expect(rc.status).toBe(400);
    expect(rc.body.reason).toBe('audience');
    const rl = await redeem(l, 'LAWPRO');
    expect(rl.status).toBe(200);
    expect(rl.body.plan).toBe('pro');
  });

  test('скидка один раз на человека: вторая запись того же клиента без скидки', async () => {
    const res = await createPromo({ code: 'ONCE10', discountPercent: 10 });
    expect(res.body).toMatchObject({ kind: 'discount', onePerUser: true, audience: 'client' });
    const c = await makeClient('kinds-once@test.uz');
    const { user: lawyer } = await makeLawyer('kinds-once-lawyer@test.uz', { price: 200000 });
    const book = () => request(app).post(`/api/client/lawyers/${lawyer.id}/book`).set('Authorization', as(c))
      .send({ question: 'q', consultationType: 'chat', promoCode: 'ONCE10', acceptedTerms: true, legalVersion: '2026-08-13' });
    const first = await book();
    expect(first.status).toBe(201);
    expect(Number(first.body.consultation.price)).toBe(180000);
    expect((await validatePromo('ONCE10', 200000, { userId: c.id })).reason).toBe('used');
    const second = await book();
    expect(Number(second.body.consultation.price)).toBe(200000);
    const who = await request(app).get(`/api/admin/promos/${res.body.id}/redemptions`).set('Authorization', adminAuth);
    expect(who.body).toHaveLength(1);
    expect(who.body[0].user.email).toBe('kinds-once@test.uz');
  });

  test('скидку вводят при записи, а не в профиле', async () => {
    const c = await makeClient('kinds-atbooking@test.uz');
    const r = await redeem(c, 'ONCE10');
    expect(r.body.reason).toBe('atBooking');
  });

  test('подарок — одному человеку; новые люди считаются, старые нет', async () => {
    const res = await createPromo({ code: 'GIFT-ANNA', preset: 'gift', plan: 'pro', planDays: 30, usageLimit: 50, note: 'Анне' });
    expect(res.body.usageLimit).toBe(1);
    const old = await makeClient('kinds-old@test.uz');
    await User.update({ createdAt: new Date(Date.now() - 3 * 86400000) }, { where: { id: old.id }, silent: true });
    const fam = await createPromo({ code: 'FAMILY', preset: 'friends', plan: 'pro' });
    const fresh = await makeClient('kinds-new@test.uz');
    expect((await redeem(old, 'FAMILY')).status).toBe(200);
    expect((await redeem(fresh, 'FAMILY')).status).toBe(200);
    const list = await request(app).get('/api/admin/promos').set('Authorization', adminAuth);
    expect(list.body.find((p) => p.id === fam.body.id)).toMatchObject({ usedCount: 2, newPeople: 1, preset: 'friends' });
    const who = await request(app).get(`/api/admin/promos/${fam.body.id}/redemptions`).set('Authorization', adminAuth);
    expect(who.body.find((r) => r.user.email === 'kinds-new@test.uz').new).toBe(true);
    expect(who.body.find((r) => r.user.email === 'kinds-old@test.uz').new).toBe(false);
  });

  test('журнал: создание, выключение и правка записаны; записи журнала не меняются', async () => {
    const res = await createPromo({ code: 'LOGME', discountPercent: 15 });
    await request(app).patch(`/api/admin/promos/${res.body.id}`).set('Authorization', adminAuth).send({ isActive: false });
    await request(app).patch(`/api/admin/promos/${res.body.id}`).set('Authorization', adminAuth).send({ usageLimit: 20, note: 'для блогера' });
    await request(app).patch(`/api/admin/promos/${res.body.id}`).set('Authorization', adminAuth).send({ usageLimit: 20 }); // без изменений — без записи
    const events = await request(app).get('/api/admin/promos/events').set('Authorization', adminAuth);
    const mine = events.body.filter((e) => e.promoId === res.body.id).map((e) => e.action).reverse();
    expect(mine).toEqual(['promo.create', 'promo.disable', 'promo.update']);
    expect(events.body[0].admin.email).toBe('kinds-admin@test.uz');
    const row = await AdminEvent.findOne({ where: { targetId: res.body.id } });
    await expect(row.update({ action: 'x' })).rejects.toThrow('append-only');
    await expect(row.destroy()).rejects.toThrow('append-only');
  });

  test('использованный код не удаляется, только выключается; неиспользованный удаляется', async () => {
    const used = await Promo.findOne({ where: { code: 'FAMILY' } });
    expect((await request(app).delete(`/api/admin/promos/${used.id}`).set('Authorization', adminAuth)).status).toBe(409);
    const unused = await createPromo({ code: 'NOBODY', discountPercent: 5 });
    expect((await request(app).delete(`/api/admin/promos/${unused.body.id}`).set('Authorization', adminAuth)).status).toBe(200);
    expect(await AdminEvent.count({ where: { action: 'promo.delete', targetId: unused.body.id } })).toBe(1);
  });

  test('случайный код: 8 знаков без похожих букв; короткий или с пробелом — отказ; не админ не создаёт', async () => {
    const codes = new Set(Array.from({ length: 200 }, generateCode));
    expect(codes.size).toBe(200);
    codes.forEach((c) => expect(c).toMatch(new RegExp(`^[${ALPHABET}]{4}-[${ALPHABET}]{4}$`)));
    const gen = await request(app).get('/api/admin/promos/new-code').set('Authorization', adminAuth);
    expect(gen.body.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect((await createPromo({ code: 'AB', discountPercent: 5 })).status).toBe(400);
    expect((await createPromo({ code: 'MY CODE', discountPercent: 5 })).status).toBe(400);
    const c = await makeClient('kinds-hacker@test.uz');
    const res = await request(app).post('/api/admin/promos').set('Authorization', as(c)).send({ code: 'HACKME', preset: 'ai', aiCredits: 1000 });
    expect(res.status).toBe(403);
    expect(await Promo.count({ where: { code: 'HACKME' } })).toBe(0);
  });
});
