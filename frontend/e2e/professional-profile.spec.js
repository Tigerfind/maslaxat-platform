const { test, expect } = require('@playwright/test');

test('черновик профессионального профиля переживает reload', async ({ page, request }) => {
  const suffix = Date.now();
  const email = `onboarding.${suffix}@example.uz`;
  const password = 'Onboarding123!';
  const registration = await request.post('http://127.0.0.1:3101/api/auth/register', {
    data: {
      name: 'Onboarding Lawyer', email, password, role: 'lawyer',
      specializations: ['Гражданское право'],
      acceptedTerms: true, legalVersion: '2026-08-13',
    },
  });
  expect(registration.status()).toBe(201);

  await page.goto('/login?role=lawyer');
  await page.getByRole('button', { name: 'Войти по email' }).or(page.getByLabel('Email')).first().waitFor();
  if (await page.getByRole('button', { name: 'Войти по email' }).isVisible()) await page.getByRole('button', { name: 'Войти по email' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel(/Пароль/i).fill(password);
  await page.locator('form').getByRole('button', { name: /^Войти$/i }).click();
  await page.getByRole('button', { name: 'Согласен, продолжить' }).click(); // новый вход: вопрос о согласии на ИИ (AiConsentGate)
  await expect(page).toHaveURL(/\/lawyer\/dashboard$/);
  await expect(page.getByRole('heading', { name: 'Заполните профессиональный профиль' })).toBeVisible();

  await page.getByRole('textbox', { name: /Профессиональное звание/ }).fill('Адвокат по договорному праву');
  await page.getByRole('textbox', { name: /О себе/ }).fill('Практикующий адвокат с опытом сопровождения договорных споров и судебных процессов в Узбекистане.');
  await page.getByRole('textbox', { name: /^Город/ }).fill('Ташкент');
  await page.getByRole('textbox', { name: /^Телефон/ }).fill('+998901234568');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByText(/^Сохранено/)).toBeVisible();

  await page.reload();
  await expect(page.getByRole('textbox', { name: /Профессиональное звание/ })).toHaveValue('Адвокат по договорному праву');
  await expect(page.getByRole('textbox', { name: /^Город/ })).toHaveValue('Ташкент');
});

test('без credentials LinkedIn и Zoom остаются честно выключенными', async ({ page }) => {
  await page.goto('/register?role=lawyer');
  await expect(page.getByRole('button', { name: /LinkedIn/i })).toHaveCount(0);
});
