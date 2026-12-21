const request = require('supertest');
const app = require('../src/server');
const { resetDb, models, tokenFor, makeClient } = require('./helpers');

const { User, PhoneOtp } = models;

beforeAll(async () => {
  await resetDb();
});

describe('auth-закалка из аудита', () => {
  test('токен, выданный ДО смены пароля, отклоняется (passwordChangedAt)', async () => {
    const user = await makeClient('ah-c1@test.uz');
    const token = tokenFor(user); // iat ≈ сейчас

    // до смены пароля токен рабочий
    const before = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(before.status).toBe(200);

    // пароль сменён «в будущем» → старый токен инвалиден
    await User.update({ passwordChangedAt: new Date(Date.now() + 5000) }, { where: { id: user.id } });
    const after = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    expect(after.status).toBe(401);
  });

  test('resend-verification без пользователя не роняет (404, не 500)', async () => {
    // токен валиден, но пользователя нет в БД
    const ghost = await makeClient('ah-ghost@test.uz');
    const token = tokenFor(ghost);
    await User.destroy({ where: { id: ghost.id } });
    const res = await request(app).post('/api/auth/resend-verification').set('Authorization', `Bearer ${token}`);
    expect([401, 404]).toContain(res.status); // 401 (нет юзера в authenticate) или 404 — но не 500
  });

  test('reset token потребляется атомарно при параллельных запросах', async () => {
    const user = await makeClient('ah-reset@test.uz');
    await user.update({ resetToken: 'one-use-token', resetTokenExpiry: new Date(Date.now() + 60000) });
    const responses = await Promise.all([
      request(app).post('/api/auth/reset-password').send({ token: 'one-use-token', password: 'new-password-a' }),
      request(app).post('/api/auth/reset-password').send({ token: 'one-use-token', password: 'new-password-b' }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
    await user.reload();
    expect(user.resetToken).toBeNull();
  });

  test('проверка ссылки сброса не расходует её', async () => {
    const user = await makeClient('ah-reset-check@test.uz');
    await user.update({ resetToken: 'check-token', resetTokenExpiry: new Date(Date.now() + 60000) });
    const live = await request(app).post('/api/auth/reset-password/check').send({ token: 'check-token' });
    expect(live.body).toEqual({ valid: true });
    const dead = await request(app).post('/api/auth/reset-password/check').send({ token: 'nope' });
    expect(dead.body).toEqual({ valid: false });
    const empty = await request(app).post('/api/auth/reset-password/check').send({});
    expect(empty.body).toEqual({ valid: false });
    await user.reload();
    expect(user.resetToken).toBe('check-token');
  });

  test('после сброса пароля человек сразу входит; с 2FA — только через код', async () => {
    const user = await makeClient('ah-reset-in@test.uz');
    await user.update({ resetToken: 'in-token', resetTokenExpiry: new Date(Date.now() + 60000) });
    const res = await request(app).post('/api/auth/reset-password').send({ token: 'in-token', password: 'new-password-in' });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('client');
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.status).toBe(200);

    const guarded = await makeClient('ah-reset-2fa@test.uz');
    await guarded.update({ twoFactorEnabled: true, twoFactorSecret: 'JBSWY3DPEHPK3PXP', resetToken: '2fa-token', resetTokenExpiry: new Date(Date.now() + 60000) });
    const res2 = await request(app).post('/api/auth/reset-password').send({ token: '2fa-token', password: 'new-password-2f' });
    expect(res2.status).toBe(200);
    expect(res2.body.twoFactorRequired).toBe(true);
    expect(res2.body.token).toBeUndefined();
  });

  test('параллельный перебор OTP ограничен пятью атомарными попытками', async () => {
    const phone = '+998901112233';
    await makeClient('ah-otp@test.uz', { phone });
    await PhoneOtp.create({ phone, code: '654321', expiresAt: new Date(Date.now() + 60000) });
    const responses = await Promise.all(Array.from({ length: 12 }, () =>
      request(app).post('/api/auth/phone/verify').send({ phone, code: '000000' })));
    const wrong = responses.filter((response) => response.body.error === 'Неверный код');
    expect(wrong.length).toBeLessThanOrEqual(4);
    expect(await PhoneOtp.findOne({ where: { phone } })).toBeNull();
  });
});
