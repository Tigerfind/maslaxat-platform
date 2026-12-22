process.env.AUTH_RATE_LIMIT_MAX = '100000'; // общий лимит с одного адреса; лимиты на человека ниже остаются настоящими
const request = require('supertest');
const { authenticator } = require('otplib');
const app = require('../src/server');
const { resetDb, models, tokenFor, makeLawyer, makeClient, makeAdmin } = require('./helpers');

const { User, PhoneOtp } = models;
const socialAuth = require('../src/services/socialAuthService');

beforeAll(async () => {
  await resetDb();
});

describe('2FA (TOTP)', () => {
  test('setup → enable → login требует код → verify выдаёт токен', async () => {
    const { user: lawyer } = await makeLawyer('twofa1@test.uz');
    const token = tokenFor(lawyer);

    // setup
    const setup = await request(app).post('/api/2fa/setup').set('Authorization', `Bearer ${token}`);
    expect(setup.status).toBe(200);
    expect(setup.body.secret).toBeTruthy();
    expect(setup.body.qrDataUrl).toMatch(/^data:image\/png/);

    // enable верным кодом
    const code = authenticator.generate(setup.body.secret);
    const enable = await request(app).post('/api/2fa/enable')
      .set('Authorization', `Bearer ${token}`).send({ token: code });
    expect(enable.status).toBe(200);
    expect(enable.body.backupCodes).toHaveLength(8);
    expect(enable.body.token).toBeTruthy();
    const oldSession = await request(app).get('/api/2fa/status').set('Authorization', `Bearer ${token}`);
    const currentSession = await request(app).get('/api/2fa/status').set('Authorization', `Bearer ${enable.body.token}`);
    expect(oldSession.status).toBe(401);
    expect(currentSession.status).toBe(200);

    // логин теперь требует 2FA (пароль из хелпера makeLawyer — 'passw0rd')
    const login = await request(app).post('/api/auth/login')
      .send({ email: 'twofa1@test.uz', password: 'passw0rd' });
    expect(login.status).toBe(200);
    expect(login.body.twoFactorRequired).toBe(true);
    expect(login.body.token).toBeUndefined();
    expect(login.body.tempToken).toBeTruthy();

    // verify верным TOTP → полный токен
    const code2 = authenticator.generate(setup.body.secret);
    const verify = await request(app).post('/api/auth/login/2fa')
      .send({ tempToken: login.body.tempToken, code: code2 });
    expect(verify.status).toBe(200);
    expect(verify.body.token).toBeTruthy();
    expect(verify.body.role).toBe('lawyer');
  });

  test('verify неверным кодом → 400', async () => {
    const { user: lawyer } = await makeLawyer('twofa2@test.uz');
    const token = tokenFor(lawyer);
    const setup = await request(app).post('/api/2fa/setup').set('Authorization', `Bearer ${token}`);
    await request(app).post('/api/2fa/enable').set('Authorization', `Bearer ${token}`)
      .send({ token: authenticator.generate(setup.body.secret) });

    const login = await request(app).post('/api/auth/login')
      .send({ email: 'twofa2@test.uz', password: 'passw0rd' });
    const bad = await request(app).post('/api/auth/login/2fa')
      .send({ tempToken: login.body.tempToken, code: '000000' });
    expect(bad.status).toBe(400);
  });

  test('резервный код работает один раз', async () => {
    const { user: lawyer } = await makeLawyer('twofa3@test.uz');
    const token = tokenFor(lawyer);
    const setup = await request(app).post('/api/2fa/setup').set('Authorization', `Bearer ${token}`);
    const enable = await request(app).post('/api/2fa/enable').set('Authorization', `Bearer ${token}`)
      .send({ token: authenticator.generate(setup.body.secret) });
    const backup = enable.body.backupCodes[0];

    const l1 = await request(app).post('/api/auth/login').send({ email: 'twofa3@test.uz', password: 'passw0rd' });
    const v1 = await request(app).post('/api/auth/login/2fa').send({ tempToken: l1.body.tempToken, code: backup });
    expect(v1.status).toBe(200);
    expect(v1.body.token).toBeTruthy();

    // повтор того же резервного кода → 400
    const l2 = await request(app).post('/api/auth/login').send({ email: 'twofa3@test.uz', password: 'passw0rd' });
    const v2 = await request(app).post('/api/auth/login/2fa').send({ tempToken: l2.body.tempToken, code: backup });
    expect(v2.status).toBe(400);
  });

  test('challenge-токен (twoFactorRequired) НЕ пускает на защищённые роуты', async () => {
    const { user: lawyer } = await makeLawyer('twofa4@test.uz');
    const token = tokenFor(lawyer);
    const setup = await request(app).post('/api/2fa/setup').set('Authorization', `Bearer ${token}`);
    await request(app).post('/api/2fa/enable').set('Authorization', `Bearer ${token}`)
      .send({ token: authenticator.generate(setup.body.secret) });

    const login = await request(app).post('/api/auth/login')
      .send({ email: 'twofa4@test.uz', password: 'passw0rd' });
    const tempToken = login.body.tempToken;
    expect(tempToken).toBeTruthy();

    // С challenge-токеном нельзя ходить по защищённым роутам (иначе обход 2FA)
    const res = await request(app).get('/api/2fa/status').set('Authorization', `Bearer ${tempToken}`);
    expect(res.status).toBe(401);
    const emailVerify = await request(app).post('/api/auth/verify-email')
      .set('Authorization', `Bearer ${tempToken}`).send({ code: '123456' });
    const emailResend = await request(app).post('/api/auth/resend-verification')
      .set('Authorization', `Bearer ${tempToken}`);
    expect(emailVerify.status).toBe(401);
    expect(emailResend.status).toBe(401);
  });

  const loginAs = (email) => request(app).post('/api/auth/login').send({ email, password: 'passw0rd' });
  const second = (tempToken, code) => request(app).post('/api/auth/login/2fa').send({ tempToken, code });
  const turnOn = async (user) => {
    const auth = `Bearer ${tokenFor(user)}`;
    const { body: { secret } } = await request(app).post('/api/2fa/setup').set('Authorization', auth);
    const { body } = await request(app).post('/api/2fa/enable').set('Authorization', auth).send({ token: authenticator.generate(secret) });
    return { secret, ...body };
  };
  const disable = (auth, token) => request(app).post('/api/2fa/disable').set('Authorization', `Bearer ${auth}`).send({ token });

  test.each([['client', (e) => makeClient(e)], ['lawyer', async (e) => (await makeLawyer(e)).user]])('%s: включение → вход с кодом → отключение → вход без кода', async (role, make) => {
    const email = `twofa-full-${role}@test.uz`;
    const user = await make(email);
    const status = await request(app).get('/api/2fa/status').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(status.body).toEqual({ enabled: false, available: true });

    const { secret } = await turnOn(user);
    const first = await loginAs(email);
    expect(first.body.token).toBeUndefined();
    const entered = await second(first.body.tempToken, authenticator.generate(secret));
    expect(entered.status).toBe(200);

    expect((await disable(entered.body.token, '000000')).status).toBe(400);
    const off = await disable(entered.body.token, authenticator.generate(secret));
    expect(off.status).toBe(200);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${entered.body.token}`)).status).toBe(401);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${off.body.token}`)).status).toBe(200);
    expect((await loginAs(email)).body.token).toBeTruthy();
  });

  test('отключение: после 10 попыток закрыто даже для верного кода, другой человек не задет', async () => {
    const user = await makeClient('twofa-brute-off@test.uz');
    const other = await makeClient('twofa-brute-other@test.uz');
    const mine = await turnOn(user);
    const theirs = await turnOn(other);
    for (let i = 0; i < 10; i += 1) expect((await disable(mine.token, '000000')).status).toBe(400);
    const blocked = await disable(mine.token, authenticator.generate(mine.secret));
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeTruthy();
    expect((await User.findByPk(user.id)).twoFactorEnabled).toBe(true);
    expect((await disable(theirs.token, authenticator.generate(theirs.secret))).status).toBe(200);
  });

  test('вход: новый ввод пароля не обнуляет попытки кода', async () => {
    const email = 'twofa-brute-in@test.uz';
    const { secret } = await turnOn(await makeClient(email));
    for (let i = 0; i < 10; i += 1) expect((await second((await loginAs(email)).body.tempToken, '000000')).status).toBe(400);
    expect((await second((await loginAs(email)).body.tempToken, authenticator.generate(secret))).status).toBe(429);
  });

  test('один резервный код в двух одновременных запросах даёт один вход', async () => {
    const email = 'twofa-race@test.uz';
    const { backupCodes } = await turnOn(await makeClient(email));
    const { tempToken } = (await loginAs(email)).body;
    const got = await Promise.all([second(tempToken, backupCodes[0]), second(tempToken, backupCodes[0])]);
    expect(got.map((r) => r.status).sort()).toEqual([200, 400]);
  });

  test('заблокированный между шагами не входит; вход по телефону подписан телефоном, а не служебной почтой', async () => {
    const email = '998901230000@phone.maslaxat.uz';
    const user = await makeClient(email, { phone: '+998901230000' });
    const setup = await request(app).post('/api/2fa/setup').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect(decodeURIComponent(setup.body.otpauthUrl)).toContain('+998901230000');
    expect(setup.body.otpauthUrl).not.toContain('phone.maslaxat.uz');
    const { secret } = await turnOn(user);
    const { tempToken } = (await loginAs(email)).body;
    await user.update({ isActive: false });
    expect((await second(tempToken, authenticator.generate(secret))).status).toBe(403);
  });

  test('админ сбрасывает 2FA потерявшему телефон: вход по паролю, прежние входы закрыты, есть журнал и уведомление', async () => {
    const email = 'twofa-lost@test.uz';
    const user = await makeClient(email);
    const admin = await makeAdmin('twofa-reset-admin@test.uz');
    const reset = (who, id) => request(app).post(`/api/admin/users/${id}/reset-2fa`).set('Authorization', `Bearer ${tokenFor(who)}`);
    const { token, secret } = await turnOn(user);
    const { tempToken } = (await loginAs(email)).body;
    const list = await request(app).get('/api/admin/users?search=twofa-lost').set('Authorization', `Bearer ${tokenFor(admin)}`);
    expect(list.body.users[0].twoFactorEnabled).toBe(true);
    expect(list.text).not.toContain(secret);

    const stranger = await makeClient('twofa-reset-stranger@test.uz');
    expect((await reset(stranger, user.id)).status).toBe(403);
    expect((await User.findByPk(user.id)).twoFactorEnabled).toBe(true);
    expect((await reset(admin, user.id)).status).toBe(200);

    const after = await User.findByPk(user.id);
    expect([after.twoFactorEnabled, after.twoFactorSecret, after.twoFactorBackupCodes]).toEqual([false, null, []]);
    expect((await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
    expect((await second(tempToken, authenticator.generate(secret))).status).toBe(401);
    expect((await loginAs(email)).body.token).toBeTruthy();
    expect(await models.AdminEvent.count({ where: { adminId: admin.id, action: 'user.reset2fa', targetId: user.id } })).toBe(1);
    expect(await models.Notification.count({ where: { userId: user.id, type: 'two_factor_reset' } })).toBe(1);
    expect((await reset(admin, user.id)).status).toBe(409);
    const other = await makeAdmin('twofa-reset-admin2@test.uz');
    await turnOn(other);
    expect((await reset(admin, other.id)).status).toBe(403);
    expect((await User.findByPk(other.id)).twoFactorEnabled).toBe(true);
  });

  test('вход по телефону не обходит включённую 2FA', async () => {
    const { user } = await makeLawyer('twofa-phone@test.uz');
    await user.update({ twoFactorEnabled: true, twoFactorSecret: 'secret' });
    await PhoneOtp.create({ phone: user.phone, code: '123456', expiresAt: new Date(Date.now() + 60000) });
    const response = await request(app).post('/api/auth/phone/verify').send({ phone: user.phone, code: '123456' });
    expect(response.status).toBe(200);
    expect(response.body.twoFactorRequired).toBe(true);
    expect(response.body.tempToken).toBeTruthy();
    expect(response.body.token).toBeUndefined();
  });

  test('Google и Telegram не обходят включённую 2FA', async () => {
    const { user } = await makeLawyer('twofa-social@test.uz');
    await user.update({ twoFactorEnabled: true, twoFactorSecret: 'secret', telegramId: 'tg-twofa' });
    const googleEnabled = jest.spyOn(socialAuth, 'googleEnabled').mockReturnValue(true);
    const googleVerify = jest.spyOn(socialAuth, 'verifyGoogleToken').mockResolvedValue({ googleId: 'g-twofa', email: user.email, name: user.name });
    const telegramEnabled = jest.spyOn(socialAuth, 'telegramEnabled').mockReturnValue(true);
    const telegramVerify = jest.spyOn(socialAuth, 'verifyTelegramAuth').mockReturnValue({ telegramId: 'tg-twofa', name: user.name });
    try {
      for (const response of [
        await request(app).post('/api/auth/google').send({ credential: 'verified' }),
        await request(app).post('/api/auth/telegram').send({ id: 'tg-twofa' }),
      ]) {
        expect(response.status).toBe(200);
        expect(response.body.twoFactorRequired).toBe(true);
        expect(response.body.tempToken).toBeTruthy();
        expect(response.body.token).toBeUndefined();
      }
    } finally {
      googleEnabled.mockRestore();
      googleVerify.mockRestore();
      telegramEnabled.mockRestore();
      telegramVerify.mockRestore();
    }
  });
});
