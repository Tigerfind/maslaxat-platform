process.env.TELEGRAM_BOT_TOKEN = '123456:secret-part';
process.env.FRONTEND_URL = 'https://site.test';
jest.mock('axios');

const crypto = require('crypto');
const axios = require('axios');
const request = require('supertest');
const app = require('../src/server');
const bot = require('../src/services/telegramBot');
const { createNotification } = require('../src/services/notificationService');
const { resetDb, models, makeClient, makeAdmin, tokenFor } = require('./helpers');

const LEGAL = { acceptedTerms: true, legalVersion: '2026-08-13' };
const hmac = (key, text) => crypto.createHmac('sha256', key).update(text).digest();
// Подписываем так, как это делает Telegram
const initData = (user = { id: 77, first_name: 'Anna' }, at = Math.floor(Date.now() / 1000), token = process.env.TELEGRAM_BOT_TOKEN) => {
  const fields = { auth_date: at, query_id: 'q', signature: 's', user: JSON.stringify(user) };
  const hash = hmac(hmac('WebAppData', token), Object.keys(fields).sort().map((k) => `${k}=${fields[k]}`).join('\n')).toString('hex');
  return new URLSearchParams({ ...fields, hash }).toString();
};
const login = (body) => request(app).post('/api/auth/telegram').send(body);
const link = (user, body) => request(app).post('/api/auth/telegram/link').set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
const hook = (body, secret = bot.webhookSecret()) => request(app).post('/api/telegram/webhook').set('X-Telegram-Bot-Api-Secret-Token', secret).send(body);
const said = (text, extra = {}) => ({ message: { text, chat: { id: 77, type: 'private' }, from: { first_name: 'Анна', language_code: 'ru' }, ...extra } });

beforeEach(async () => { await resetDb(); axios.post.mockReset().mockResolvedValue({ data: { result: true } }); });

test('/start отвечает на языке человека и даёт кнопку мини-приложения', async () => {
  const ru = (await hook(said('/start'))).body;
  expect(ru).toMatchObject({ method: 'sendMessage', chat_id: 77 });
  expect(ru.text).toContain('Здравствуйте, Анна!');
  expect(ru.reply_markup.inline_keyboard[0][0].web_app.url).toBe('https://site.test/tg');
  expect((await hook(said('/start', { from: { language_code: 'uz' } }))).body.text).toContain('Assalomu alaykum!');
  expect((await hook(said('у меня вопрос'))).body.text).toContain('в приложении');
});

test('вебхук без секрета закрыт, в группах бот молчит', async () => {
  expect((await hook(said('/start'), 'wrong')).status).toBe(403);
  expect((await request(app).post('/api/telegram/webhook').send(said('/start'))).status).toBe(403);
  expect((await hook(said('/start', { chat: { id: 1, type: 'group' } }))).body).toEqual({});
});

test('мини-приложение: новый человек сначала принимает условия, потом входит сразу', async () => {
  const first = await login({ initData: initData() });
  expect(first.status).toBe(200);
  expect(first.body).toMatchObject({ needLegal: true });
  expect(first.body.token).toBeUndefined();
  const made = await login({ initData: initData(), ...LEGAL });
  expect(made.body.user).toMatchObject({ telegramId: '77', name: 'Anna' });
  expect((await login({ initData: initData() })).body.user.id).toBe(made.body.user.id);
});

test.each([
  ['подпись чужого бота', () => initData(undefined, undefined, '999:other')],
  ['старше суток', () => initData(undefined, Math.floor(Date.now() / 1000) - 90000)],
  ['подменённый человек', () => initData().replace('77', '78')],
  ['мусор', () => 'hash=zz'],
])('мини-приложение отклоняет: %s', async (_name, make) => {
  expect((await login({ initData: make(), ...LEGAL })).status).toBe(401);
});

test('привязка к своему аккаунту: вход ведёт в него же, занятый Telegram и администратор — отказ', async () => {
  const anna = await makeClient('tg-a@test.uz');
  const other = await makeClient('tg-b@test.uz');
  expect((await link(anna, { initData: initData() })).body.user.telegramId).toBe('77');
  expect((await login({ initData: initData() })).body.user.id).toBe(anna.id);
  expect((await link(other, { initData: initData() })).status).toBe(409);
  expect((await link(anna, { initData: initData({ id: 78 }) })).status).toBe(409);
  expect((await link(await makeAdmin('tg-adm@test.uz'), { initData: initData({ id: 79 }) })).status).toBe(403);
  expect((await link(other, { initData: 'hash=00' })).status).toBe(400);
});

test('уведомление: заголовок без подробностей дела, выключатель работает', async () => {
  const anna = await makeClient('tg-n@test.uz');
  await anna.update({ telegramId: '77' });
  const sent = () => axios.post.mock.calls.filter(([url]) => url.endsWith('/sendMessage'));
  const settle = () => new Promise((r) => { setTimeout(r, 100); });
  const note = await createNotification(anna.id, 'case_deadline', 'Напоминание о сроке', 'Развод Анны', {}, { push: false });
  await settle();
  expect(sent()).toHaveLength(1);
  expect(sent()[0][1]).toMatchObject({ chat_id: '77', text: 'Напоминание о сроке' });
  expect(JSON.stringify(sent()[0][1])).not.toContain('Развод');
  expect(sent()[0][1].reply_markup.inline_keyboard[0][0].web_app.url).toBe(`https://site.test/tg?n=${note.id}`);
  await anna.update({ settings: { telegramNotifications: false } });
  await createNotification(anna.id, 'case_deadline', 'Ещё', 'x');
  await settle();
  expect(sent()).toHaveLength(1);
});
