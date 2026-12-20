process.env.TELEGRAM_BOT_TOKEN = '123456:secret-part';
process.env.FRONTEND_URL = 'https://site.test';
process.env.TELEGRAM_BOT_USERNAME = 'test_bot';
jest.mock('axios');
// Redis в памяти: по умолчанию его нет, очередь живёт в процессе
let mockRedis = null;
jest.mock('../src/config/redis', () => ({ ...jest.requireActual('../src/config/redis'), getRedis: () => mockRedis }));
const memoryRedis = () => {
  const kv = new Map();
  const queue = new Map();
  return {
    queue,
    set: async (k, v) => { kv.set(k, v); return 'OK'; },
    getDel: async (k) => { const v = kv.get(k) ?? null; kv.delete(k); return v; },
    zAdd: async (_q, { score, value }) => { queue.set(value, score); },
    zRangeByScore: async (_q, _min, max) => [...queue].filter(([, score]) => score <= max).map(([id]) => id),
    zRem: async (_q, id) => Number(queue.delete(id)),
    eval: async () => [1, 60],
  };
};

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
const said = (text, extra = {}) => ({ message: { text, chat: { id: 77, type: 'private' }, from: { id: 77, first_name: 'Анна', language_code: 'ru' }, ...extra } });

beforeEach(async () => { mockRedis = null; await resetDb(); axios.post.mockReset().mockResolvedValue({ data: { result: true } }); });

test('/start отвечает на языке человека и даёт кнопку мини-приложения', async () => {
  const ru = (await hook(said('/start'))).body;
  expect(ru).toMatchObject({ method: 'sendMessage', chat_id: 77 });
  expect(ru.text).toContain('Здравствуйте, Анна!');
  expect(ru.reply_markup.inline_keyboard[0][0].web_app.url).toBe('https://site.test/tg');
  expect((await hook(said('/start', { from: { id: 77, language_code: 'uz' } }))).body.text).toContain('Assalomu alaykum!');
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

describe('очередь и привязка через бота', () => {
  const sent = () => axios.post.mock.calls.filter(([url]) => url.endsWith('/sendMessage')).map(([, body]) => body);
  const person = async (email, extra) => { const user = await makeClient(email); await user.update({ telegramId: '77', ...extra }); return user; };
  const queued = async (userId, type, title, metadata = {}) => { const n = await createNotification(userId, type, title, 'x', metadata, { push: false }); await new Promise((r) => { setTimeout(r, 60); }); return n; };
  const due = () => { for (const id of mockRedis.queue.keys()) mockRedis.queue.set(id, 0); return bot.drain(); };
  beforeEach(() => { mockRedis = memoryRedis(); });

  test('ссылка с сайта привязывает один раз, в ответе видно чей аккаунт', async () => {
    const anna = await makeClient('anna@test.uz');
    const { body } = await request(app).post('/api/telegram/link').set('Authorization', `Bearer ${tokenFor(anna)}`);
    expect(body.url).toMatch(/^https:\/\/t\.me\/test_bot\?start=link_[\w-]{32}$/);
    const code = body.url.split('start=')[1];
    expect((await hook(said(`/start ${code}`))).body.text).toContain('an***@test.uz');
    expect((await anna.reload()).telegramId).toBe('77');
    expect((await hook(said(`/start ${code}`))).body.text).toContain('уже не действует');
    expect((await request(app).post('/api/telegram/link')).status).toBe(401);
  });

  test('чужой Telegram и администратор: бот отказывает', async () => {
    await person('busy@test.uz');
    const linkFor = async (user) => `/start ${(await bot.createLink(user.id)).split('start=')[1]}`;
    expect((await hook(said(await linkFor(await makeClient('two@test.uz'))))).body.text).toContain('другому аккаунту');
    expect((await hook(said(await linkFor(await makeAdmin('adm@test.uz'))))).body.text).toContain('администратора');
  });

  test('«Отключить» снимает привязку, но не единственный вход', async () => {
    const anna = await person('anna@test.uz');
    const off = (user) => request(app).delete('/api/auth/telegram/link').set('Authorization', `Bearer ${tokenFor(user)}`);
    expect((await off(anna)).body.user.telegramId).toBeNull();
    expect((await off(await person('tg77@telegram.local'))).status).toBe(409);
  });

  test('команды: /settings ведёт в настройки, /help объясняет', async () => {
    expect((await hook(said('/settings'))).body.reply_markup.inline_keyboard[0][0].web_app.url).toBe('https://site.test/tg?open=settings');
    expect((await hook(said('/help@test_bot'))).body.text).toContain('/settings');
  });

  test('уходит один раз, даже если очередь разобрали дважды', async () => {
    const anna = await person('anna@test.uz');
    const n = await queued(anna.id, 'booking_accepted', 'Консультация подтверждена');
    await Promise.all([bot.deliver(n.id), bot.deliver(n.id)]);
    await due();
    expect(sent()).toHaveLength(1);
    expect(mockRedis.queue.size).toBe(0);
  });

  test('бот заблокирован: отмечаем и молчим, /start снимает отметку', async () => {
    const anna = await person('anna@test.uz');
    axios.post.mockRejectedValueOnce({ response: { status: 403, data: { description: 'Forbidden: bot was blocked by the user' } } });
    await queued(anna.id, 'invoice', 'Счёт'); await due();
    expect((await anna.reload()).telegramBlockedAt).toBeTruthy();
    await queued(anna.id, 'invoice', 'Счёт 2'); await due();
    expect(sent()).toHaveLength(1);
    await hook(said('/start'));
    expect((await anna.reload()).telegramBlockedAt).toBeNull();
  });

  test('Telegram просит подождать — повторяем; обрыв по времени — нет', async () => {
    const anna = await person('anna@test.uz');
    axios.post.mockRejectedValueOnce({ response: { status: 429, data: { description: 'Too Many Requests', parameters: { retry_after: 7 } } } });
    await queued(anna.id, 'invoice', 'Счёт'); await due();
    expect([...mockRedis.queue.values()][0]).toBeGreaterThan(Date.now() + 5000);
    await due();
    expect(sent()).toHaveLength(2);
    axios.post.mockRejectedValueOnce({ code: 'ECONNABORTED' });
    await queued(anna.id, 'invoice', 'Ещё'); await due(); await due();
    expect(sent()).toHaveLength(3);
  });

  test('после сбоя: напоминание старше 10 минут не шлём, счёт — шлём', async () => {
    const anna = await person('anna@test.uz');
    for (const type of ['consultation_reminder', 'invoice']) {
      const n = await queued(anna.id, type, type);
      await models.sequelize.query("UPDATE notifications SET created_at = now() - interval '2 hours' WHERE id = :id", { replacements: { id: n.id } });
    }
    await due();
    expect(sent().map((m) => m.text)).toEqual(['invoice']);
  });

  test('сообщение в чате: ждём 5 минут, прочитанное не шлём, про один чат пишем один раз', async () => {
    const anna = await person('anna@test.uz');
    const lawyer = await makeClient('other@test.uz');
    const say = async (consultationId) => {
      const message = await models.Message.create({ text: 'Здравствуйте', senderId: lawyer.id });
      await queued(anna.id, 'chat_message', 'Новое сообщение', { consultationId, messageId: message.id });
      return message;
    };
    const first = await say('c1');
    expect([...mockRedis.queue.values()][0]).toBeGreaterThan(Date.now() + 4 * 60000);
    await bot.drain();
    expect(sent()).toHaveLength(0);
    await due();
    expect(sent()).toHaveLength(1);
    await say('c1'); await due();
    expect(sent()).toHaveLength(1); // про этот чат уже писали
    await models.Message.update({ isRead: true }, { where: {} });
    expect((await first.reload()).isRead).toBe(true);
    const read = await say('c1'); await read.update({ isRead: true }); await due();
    expect(sent()).toHaveLength(1); // прочитал сам
    await say('c1'); await due();
    expect(sent()).toHaveLength(2);
  });

  test.each([['chat_message', 'telegramMessages'], ['payment_expired', 'telegramPayments'], ['invoice', 'telegramPayments'], ['new_booking', 'telegramMeetings'], ['consultation_reminder', 'telegramMeetings'], ['case_deadline', 'telegramCases']])('%s отключается выключателем %s', async (type, key) => {
    expect(bot.switchFor(type)).toBe(key);
    if (type === 'chat_message') return;
    const anna = await person('anna@test.uz', { settings: { [key]: false } });
    await queued(anna.id, type, 'Т'); await due();
    expect(sent()).toHaveLength(0);
  });
});
