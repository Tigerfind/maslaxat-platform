const { test, expect } = require('@playwright/test');
const { login, VIDEO_CONSULTATION_ID } = require('./helpers');

const APP_ORIGIN = 'http://127.0.0.1:3100';

async function createMediaContext(browser) {
  const context = await browser.newContext({ baseURL: APP_ORIGIN, serviceWorkers: 'block' });
  await context.grantPermissions(['camera', 'microphone'], { origin: APP_ORIGIN });
  return context;
}

async function hasVideoTrack(locator) {
  return locator.evaluate((video) => {
    const stream = video.srcObject;
    return Boolean(stream?.getVideoTracks().length);
  });
}

test('звонок: гудки у звонящего, мелодия у собеседника, пропущенный, отказ и ответ', async ({ browser }) => {
  test.setTimeout(90_000);
  const open = async (role) => {
    const context = await createMediaContext(browser);
    // Записываем, какие частоты звучат
    await context.addInitScript(() => {
      window.heard = [];
      const start = OscillatorNode.prototype.start;
      OscillatorNode.prototype.start = function play(...args) { window.heard.push(this.frequency.value); return start.apply(this, args); };
    });
    const page = await context.newPage();
    await login(page, role);
    return page;
  };
  const client = await open('client'), lawyer = await open('lawyer');
  const ring = client.getByRole('dialog').filter({ has: client.getByRole('button', { name: 'Принять', exact: true }) });
  const call = async () => {
    await lawyer.goto(`/consultations/video/${VIDEO_CONSULTATION_ID}`);
    await lawyer.getByRole('button', { name: 'Войти в звонок' }).click();
    await expect(ring).toBeVisible();
  };
  const missed = () => client.evaluate(async () => {
    const r = await fetch(`${window.location.origin.replace('3100', '3101')}/api/notifications`, { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
    return (await r.text()).split('Пропущенный звонок').length - 1;
  });
  try {
    await client.goto('/profile');
    await client.setViewportSize({ width: 390, height: 844 });
    const before = await missed();

    await call();
    await expect.poll(() => lawyer.evaluate(() => window.heard.includes(425))).toBe(true);
    await expect.poll(() => client.evaluate(() => window.heard.includes(440) && window.heard.includes(480))).toBe(true);
    if (process.env.RING_SHOT) await client.waitForTimeout(600).then(() => client.screenshot({ path: process.env.RING_SHOT }));
    await lawyer.goto('/lawyer/dashboard'); // не дождался
    await expect(ring).toBeHidden();
    await expect.poll(missed).toBe(before + 1);

    await call();
    await ring.getByRole('button', { name: 'Отклонить' }).click();
    await expect(lawyer.getByText('Собеседник отклонил вызов').first()).toBeVisible();
    await lawyer.evaluate(() => { window.heard = []; });
    await expect(ring).toBeHidden();
    expect(await missed()).toBe(before + 1); // отказался сам — это не пропущенный

    await call();
    expect(await lawyer.evaluate(() => window.heard.length)).toBeGreaterThan(0);
    await ring.getByRole('button', { name: 'Принять', exact: true }).click();
    await expect(client).toHaveURL(new RegExp(`/consultations/video/${VIDEO_CONSULTATION_ID}`));
    await expect.poll(() => hasVideoTrack(lawyer.getByTestId('remote-video'))).toBe(true);
  } finally {
    await client.context().close();
    await lawyer.context().close();
  }
});

test('client и lawyer устанавливают WebRTC видеосоединение', async ({ browser, request }) => {
  test.setTimeout(60_000);
  const clientContext = await createMediaContext(browser);
  const lawyerContext = await createMediaContext(browser);
  const clientPage = await clientContext.newPage();
  const lawyerPage = await lawyerContext.newPage();

  try {
    await login(clientPage, 'client');
    await login(lawyerPage, 'lawyer');
    await clientPage.setViewportSize({ width: 320, height: 700 });
    await Promise.all([
      clientPage.goto(`/consultations/video/${VIDEO_CONSULTATION_ID}`),
      lawyerPage.goto(`/consultations/video/${VIDEO_CONSULTATION_ID}`),
    ]);

    await expect(clientPage.getByText('Подготовка к звонку')).toBeVisible();
    await expect(lawyerPage.getByText('Подготовка к звонку')).toBeVisible();
    await expect.poll(() => hasVideoTrack(clientPage.getByTestId('lobby-video'))).toBe(true);
    await expect.poll(() => hasVideoTrack(lawyerPage.getByTestId('lobby-video'))).toBe(true);

    await clientPage.getByRole('button', { name: 'Войти в звонок' }).click();
    await lawyerPage.getByRole('button', { name: 'Войти в звонок' }).click();

    await expect.poll(() => hasVideoTrack(clientPage.getByTestId('remote-video'))).toBe(true);
    await expect.poll(() => hasVideoTrack(lawyerPage.getByTestId('remote-video'))).toBe(true);
    await expect(clientPage.getByRole('button', { name: 'Включить или выключить микрофон' })).toBeVisible();
    await expect(clientPage.getByRole('button', { name: 'Открыть или закрыть чат' })).toBeVisible();
    await expect(clientPage.getByRole('button', { name: 'Другие функции звонка' })).toBeVisible();
    await expect(clientPage.getByRole('button', { name: 'Завершить звонок' })).toBeVisible();
    expect(await clientPage.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);

    await clientPage.getByRole('button', { name: 'Включить или выключить камеру' }).click();
    await expect(lawyerPage.getByText('Камера выключена').first()).toBeVisible();
    await clientPage.getByRole('button', { name: 'Включить или выключить камеру' }).click();
    await expect(lawyerPage.getByText('Камера выключена')).toHaveCount(0);

    const token = await clientPage.evaluate(() => localStorage.getItem('token'));
    const consultation = await request.get(
      `http://127.0.0.1:3101/api/consultations/${VIDEO_CONSULTATION_ID}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(consultation.status()).toBe(200);
    expect((await consultation.json()).consultation.status).toBe('in_progress');
  } finally {
    await clientContext.close();
    await lawyerContext.close();
  }
});
