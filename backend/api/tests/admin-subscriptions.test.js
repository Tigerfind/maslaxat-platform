const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, tokenFor, makeAdmin, makeClient } = require('./helpers');

const { Promo, PromoRedemption, Subscription, Payment } = models;
let admin; let adminAuth;

beforeAll(async () => {
  await resetDb();
  admin = await makeAdmin('subs-admin@test.uz');
  adminAuth = `Bearer ${tokenFor(admin)}`;
});

const asUser = (u) => `Bearer ${tokenFor(u)}`;
const redeem = (u, code) => request(app).post('/api/subscriptions/redeem').set('Authorization', asUser(u)).send({ code });
const createPromo = (body) => request(app).post('/api/admin/promos').set('Authorization', adminAuth).send(body);

describe('админ: промокоды на план и подписки', () => {
  test('не админ не видит подписки и не выдаёт план', async () => {
    const c = await makeClient('subs-nonadmin@test.uz');
    expect((await request(app).get('/api/admin/subscriptions').set('Authorization', asUser(c))).status).toBe(403);
    expect((await request(app).put(`/api/admin/subscriptions/${c.id}`).set('Authorization', asUser(c)).send({ plan: 'pro' })).status).toBe(403);
  });

  test('код на план: лимит, один раз на человека, кто воспользовался, без платежей', async () => {
    const res = await createPromo({ code: 'pro30', plan: 'pro', planDays: 30, usageLimit: 2 });
    expect(res.status).toBe(201);
    expect(res.body.discountPercent).toBeNull();
    const [a, b, c] = await Promise.all(['subs-a', 'subs-b', 'subs-c'].map((n) => makeClient(`${n}@test.uz`)));

    const ra = await redeem(a, 'Pro30');
    expect(ra.status).toBe(200);
    expect(ra.body.plan).toBe('pro');
    expect(new Date(ra.body.expiresAt) - Date.now()).toBeGreaterThan(29 * 86400000);
    expect((await redeem(a, 'PRO30')).status).toBe(409); // второй раз тот же человек
    expect((await redeem(b, 'PRO30')).status).toBe(200);
    const rc = await redeem(c, 'PRO30');
    expect(rc.body.reason).toBe('limit');

    const who = await request(app).get(`/api/admin/promos/${res.body.id}/redemptions`).set('Authorization', adminAuth);
    expect(who.body.map((r) => r.user.email).sort()).toEqual(['subs-a@test.uz', 'subs-b@test.uz']);
    expect((await Promo.findByPk(res.body.id)).usedCount).toBe(2);
    expect(await Payment.count()).toBe(0);
    expect((await Subscription.findOne({ where: { userId: a.id } })).source).toBe('promo:PRO30');
  });

  test('код на план не даёт скидку при записи', async () => {
    await createPromo({ code: 'FREEPRO', plan: 'pro' });
    const c = await makeClient('subs-booking@test.uz');
    const v = await request(app).post('/api/promo/validate').set('Authorization', asUser(c)).send({ code: 'FREEPRO', amount: 200000 });
    expect(v.body.valid).toBe(false);
  });

  test('код на basic не понижает VIP (pro бессрочно)', async () => {
    await createPromo({ code: 'BASIC7', plan: 'basic', planDays: 7 });
    const vip = await makeClient('subs-vip@test.uz');
    await Subscription.create({ userId: vip.id, plan: 'pro', expiresAt: null });
    const r = await redeem(vip, 'BASIC7');
    expect(r.body.reason).toBe('better');
    const sub = await Subscription.findOne({ where: { userId: vip.id } });
    expect([sub.plan, sub.expiresAt]).toEqual(['pro', null]);
    expect(await PromoRedemption.count({ where: { userId: vip.id } })).toBe(0);
  });

  test('бессрочный код и тот же план продлевается с конца срока', async () => {
    await createPromo({ code: 'BASIC10', plan: 'basic', planDays: 10 });
    const u = await makeClient('subs-extend@test.uz');
    const end = new Date(Date.now() + 5 * 86400000);
    await Subscription.create({ userId: u.id, plan: 'basic', expiresAt: end });
    const r = await redeem(u, 'BASIC10');
    expect(new Date(r.body.expiresAt).getTime()).toBe(end.getTime() + 10 * 86400000);
  });

  test('админ выдаёт план, видит его в списке и отключает', async () => {
    const u = await makeClient('subs-manual@test.uz');
    const give = await request(app).put(`/api/admin/subscriptions/${u.id}`).set('Authorization', adminAuth).send({ plan: 'pro', expiresAt: null });
    expect(give.body.status).toBe('forever');

    const list = await request(app).get('/api/admin/subscriptions?status=forever&q=subs-manual').set('Authorization', adminAuth);
    expect(list.body).toHaveLength(1);
    expect(list.body[0]).toMatchObject({ plan: 'pro', status: 'forever', source: 'admin' });

    const past = await request(app).put(`/api/admin/subscriptions/${u.id}`).set('Authorization', adminAuth).send({ plan: 'basic', expiresAt: '2020-01-01' });
    expect(past.status).toBe(400);

    const off = await request(app).put(`/api/admin/subscriptions/${u.id}`).set('Authorization', adminAuth).send({ plan: 'free' });
    expect(off.body.status).toBe('off');
    const my = await request(app).get('/api/subscriptions/my').set('Authorization', asUser(u));
    expect(my.body.plan).toBe('free');
    expect(await Payment.count()).toBe(0);
  });

  test('выданный план (VIP) — безлимит ИИ без бесплатных консультаций; оплаченный — с ними', async () => {
    const gift = await makeClient('subs-gift@test.uz');
    await request(app).put(`/api/admin/subscriptions/${gift.id}`).set('Authorization', adminAuth).send({ plan: 'pro', expiresAt: null });
    const my = await request(app).get('/api/subscriptions/my').set('Authorization', asUser(gift));
    expect(my.body).toMatchObject({ plan: 'pro', aiLimit: null, consultationsPerMonth: 0, consultationsLeft: 0 });

    const paid = await makeClient('subs-paid@test.uz');
    await Subscription.create({ userId: paid.id, plan: 'pro', expiresAt: new Date(Date.now() + 86400000), source: 'paid' });
    const myPaid = await request(app).get('/api/subscriptions/my').set('Authorization', asUser(paid));
    expect(myPaid.body.consultationsPerMonth).toBe(3);
  });

  test('перебор кодов: 11-я попытка за час — 429', async () => {
    const u = await makeClient('subs-brute@test.uz');
    for (let i = 0; i < 10; i += 1) expect((await redeem(u, `GUESS${i}`)).status).toBe(400);
    expect((await redeem(u, 'GUESS10')).status).toBe(429);
  });

  test('код на план с неверным планом или сроком отклоняется', async () => {
    expect((await createPromo({ code: 'BAD1', plan: 'gold' })).status).toBe(400);
    expect((await createPromo({ code: 'BAD2', plan: 'pro', planDays: 0 })).status).toBe(400);
  });
});
