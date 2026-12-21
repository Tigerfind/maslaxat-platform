process.env.TELEGRAM_BOT_TOKEN = '123456:secret-part';
process.env.FRONTEND_URL = 'https://site.test';
process.env.TELEGRAM_BOT_USERNAME = 'test_bot';
process.env.UPLOAD_DIR = require('path').join(require('os').tmpdir(), 'tg-bot-test');
jest.mock('axios');
// Redis в памяти: по умолчанию его нет, очередь живёт в процессе
let mockRedis = null;
jest.mock('../src/config/redis', () => ({ ...jest.requireActual('../src/config/redis'), getRedis: () => mockRedis }));
const memoryRedis = () => {
  const kv = new Map();
  const queue = new Map();
  return {
    queue,
    set: async (k, v, o = {}) => { if (o.NX && kv.has(k)) return null; kv.set(k, v); return 'OK'; },
    del: async (k) => Number(kv.delete(k)),
    incr: async (k) => { kv.set(k, (kv.get(k) || 0) + 1); return kv.get(k); },
    decr: async (k) => { kv.set(k, (kv.get(k) || 0) - 1); return kv.get(k); },
    expire: async () => 1,
    get: async (k) => kv.get(k) ?? null,
    rPush: async (k, v) => { kv.set(k, [...(kv.get(k) || []), v]); return kv.get(k).length; },
    lRange: async (k, from, to) => (kv.get(k) || []).slice(from, to === -1 ? undefined : to + 1),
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

test('вопрос текстом переносится в elex: только владельцу, один раз; голосовое — понятный ответ', async () => {
  mockRedis = memoryRedis();
  const anna = await makeClient('anna-ask@test.uz', { telegramId: '77' });
  const other = await makeClient('other-ask@test.uz');
  const asked = (await hook(said('Арендодатель не возвращает залог'))).body;
  expect(asked.text).toMatch(/^Ответ со статьями закона даст elex/);
  const url = asked.reply_markup.inline_keyboard[0][0].web_app.url;
  const token = new URL(url).searchParams.get('ask');
  expect(url).not.toContain('залог'); // текст вопроса в ссылку не попадает
  const get = (u) => request(app).get(`/api/telegram/ask/${token}`).set('Authorization', `Bearer ${tokenFor(u)}`);
  expect((await get(other)).status).toBe(404); // чужой аккаунт не видит и не сжигает
  expect((await get(anna)).body).toEqual({ text: 'Арендодатель не возвращает залог' });
  expect((await get(anna)).status).toBe(404);
  const voice = (await hook({ message: { voice: { file_id: 'V', duration: 2 }, chat: { id: 77, type: 'private' }, from: { id: 77, language_code: 'ru' } } })).body;
  expect(voice.text).toMatch(/^Голосовые и стикеры я не разбираю/);
});

test('/start отвечает на языке человека и даёт кнопку мини-приложения', async () => {
  const ru = (await hook(said('/start'))).body;
  expect(ru).toMatchObject({ method: 'sendMessage', chat_id: 77 });
  expect(ru.text).toContain('Здравствуйте, Анна!');
  expect(ru.reply_markup.inline_keyboard[0][0].web_app.url).toBe('https://site.test/tg');
  expect((await hook(said('/start', { from: { id: 77, language_code: 'uz' } }))).body.text).toContain('Assalomu alaykum!');
  const question = (await hook(said('у меня вопрос'))).body;
  expect(question.text).toContain('в приложении');
  expect(question.reply_markup.inline_keyboard.map(([b]) => [b.text, b.web_app.url])).toEqual([['Спросить elex', 'https://site.test/tg?to=/ai-chat'], ['Открыть eMaslaXat', 'https://site.test/tg']]);
  // английский Telegram — по-русски: по задаче бот говорит на русском или узбекском
  expect((await hook(said('/start', { from: { id: 77, first_name: 'Shaxzod', language_code: 'en' } }))).body.text).toContain('Здравствуйте, Shaxzod!');
});

test('знакомому /start коротко и по роли; юристу — свой ответ на текст', async () => {
  const { makeLawyer } = require('./helpers');
  const client = await makeClient('known@test.uz');
  await client.update({ telegramId: '77' });
  const hi = (await hook(said('/start'))).body;
  expect(hi.text).toBe('Здравствуйте, Анна! Пришлите документ или фото — положу в дело, разберу и сделаю справку. Вопросы ИИ и юристу — в приложении.');
  expect(hi.reply_markup.inline_keyboard.map(([b]) => b.text)).toEqual(['Открыть eMaslaXat']); // без «Я юрист»
  await client.update({ telegramId: null });
  const law = await makeLawyer('known-law@test.uz');
  await (law.user || law).update({ telegramId: '77' });
  const lawHi = (await hook(said('/start'))).body;
  expect(lawHi.text).toMatch(/^Здравствуйте, Анна! Сюда приходят новые записи/);
  expect(lawHi.reply_markup.inline_keyboard.map(([b]) => b.text)).toEqual(['Открыть кабинет']);
  const text = (await hook(said('где мои дела'))).body;
  expect(text.text).toMatch(/^Здесь я принимаю файлы/);
  expect(text.reply_markup.inline_keyboard.map(([b]) => b.text)).toEqual(['Открыть кабинет']);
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
  expect(sent()[0][1].reply_markup.inline_keyboard[0][0]).toEqual({ text: 'Открыть дело', web_app: { url: `https://site.test/tg?n=${note.id}` } }); // кнопка говорит, куда ведёт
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

describe('файл в бот → в досье', () => {
  const fs = require('fs');
  const legalAi = require('../src/services/legalAi');
  const { reserveAi } = require('../src/middleware/aiLimit');
  const PDF = Buffer.from('%PDF-1.4 test');
  const calls = (method) => axios.post.mock.calls.filter(([url]) => url.endsWith(`/${method}`)).map(([, body]) => body);
  const until = async (check) => { for (let i = 0; i < 100 && !check(); i += 1) await new Promise((r) => { setTimeout(r, 30); }); expect(check()).toBeTruthy(); };
  const sent = (extra) => said(undefined, { document: { file_id: 'F1', file_name: 'Договор аренды.pdf', file_size: 2000 }, ...extra });
  const press = (data, from = 77) => hook({ callback_query: { id: 'cb', data, from: { id: from, language_code: 'ru' }, message: { message_id: 5, chat: { id: 77, type: 'private' } } } });
  const buttons = (body) => body.reply_markup.inline_keyboard.map(([b]) => b);
  const person = async (email, make = makeClient) => { const made = await make(email); const user = made.user || made; await user.update({ telegramId: '77' }); return user; };
  beforeEach(() => {
    mockRedis = memoryRedis();
    axios.post.mockImplementation(async (url) => ({ data: { result: url.endsWith('/getFile') ? { file_path: 'documents/file_1.pdf' } : true } }));
    axios.get.mockReset().mockResolvedValue({ data: PDF });
  });
  afterEach(() => jest.restoreAllMocks());

  test('клиент: выбирает дело, файл ложится в него, «Разобрать» присылает итог', async () => {
    const anna = await person('anna@test.uz');
    const lease = await models.ClientCase.create({ clientId: anna.id, title: 'Спор с арендодателем' });
    const asked = (await hook(sent())).body;
    expect(asked.text).toBe('Куда положить «Договор аренды.pdf»?');
    expect(buttons(asked).map((b) => b.text)).toEqual(['Спор с арендодателем', 'Новое дело', 'Просто в документы']);
    expect((await press(buttons(asked)[0].callback_data)).body).toMatchObject({ method: 'answerCallbackQuery' });
    await until(() => calls('editMessageText').some((b) => b.text.includes('в деле')));
    const doc = await models.Document.findOne({ where: { userId: anna.id } });
    expect(doc).toMatchObject({ clientCaseId: lease.id, name: 'Договор аренды.pdf', size: PDF.length });
    expect(fs.readFileSync(doc.path)).toEqual(PDF);
    expect(await models.CaseAuditEvent.count({ where: { clientCaseId: lease.id, eventType: 'document_linked' } })).toBe(1);
    const last = calls('editMessageText').at(-1);
    expect(last.text).toMatch(/^«Договор аренды\.pdf» в деле: Спор с арендодателем\.\n\nРазобрать — /);
    expect(buttons(last).map((b) => b.text)).toEqual(['Разобрать', 'Сделать справку', 'Открыть дело']);
    expect(last.reply_markup.inline_keyboard[2][0].web_app.url).toBe(`https://site.test/tg?to=/cases/${lease.id}`);
    expect(String(axios.get.mock.calls[0][0])).toBe('https://api.telegram.org/file/bot123456:secret-part/documents/file_1.pdf');
    // та же кнопка второй раз — уже ничего не кладёт
    expect((await press(buttons(asked)[0].callback_data)).body.text).toContain('устарела');

    let finish;
    const analyze = jest.spyOn(legalAi, 'analyzeDocument').mockImplementation(() => new Promise((r) => { finish = r; })); // разбор идёт, пока не отпустим
    const both = await Promise.all([press(last.reply_markup.inline_keyboard[0][0].callback_data), press(last.reply_markup.inline_keyboard[0][0].callback_data)]);
    // первое нажатие — статус сообщением, второе — подсказка, что уже идёт
    expect(both.map((r) => r.body.text || '').sort()).toEqual(['', 'Разбираю, это около минуты. Пришлю сюда.']);
    await until(() => finish);
    expect(calls('sendMessage')[0].text).toBe('Разбираю «Договор аренды.pdf»: ищу риски и слабые места. Это около минуты, пришлю сюда же.');
    expect(calls('sendChatAction').length).toBeGreaterThan(0); // «печатает…» в шапке чата
    finish({ documentType: 'Договор аренды', risk: 'Высокий', score: 40, risks: ['п. 3: a', 'п. 4: b', 'п. 5: c', 'п. 6: d'] });
    await until(() => calls('sendMessage').length === 2);
    expect(analyze).toHaveBeenCalledTimes(1);
    expect(buttons(calls('sendMessage')[1]).map((b) => b.text)).toEqual(['Сделать справку', 'Открыть дело']); // следующий шаг
    expect(calls('sendMessage')[1].text).toBe('«Договор аренды.pdf»: Договор аренды. Риск: Высокий, оценка 40 из 100.\n\n• п. 3: a\n• п. 4: b\n• п. 5: c\nи ещё 1 — в приложении');
    expect((await doc.reload()).status).toBe('rejected');
  });

  test('альбом: один вопрос на все файлы, всё в одно дело; юрист с доступом узнаёт один раз — и о сроке с сайта', async () => {
    const { makeLawyer } = require('./helpers');
    const anna = await person('anna@test.uz');
    const lease = await models.ClientCase.create({ clientId: anna.id, title: 'Спор' });
    const law = await makeLawyer('law@test.uz');
    const lawyer = law.user || law;
    await models.Matter.create({ clientId: anna.id, lawyerId: lawyer.id, clientCaseId: lease.id, title: 'Дело', rate: 1, hoursFrom: 1, hoursTo: 2, status: 'active', caseSharedAt: new Date() });
    const part = (id, name) => hook(sent({ document: { file_id: id, file_name: name, file_size: 900 }, media_group_id: 'g1' }));
    const replies = await Promise.all([part('A', 'a.pdf'), part('B', 'b.pdf'), part('C', 'c.exe')]);
    const asked = replies.map((r) => r.body).filter((b) => b.method === 'sendMessage');
    expect(asked).toHaveLength(1); // один вопрос, а не три
    expect(asked[0].text).toBe('Куда положить эти файлы? Все лягут в одно место.');
    await press(buttons(asked[0])[0].callback_data);
    await until(() => calls('editMessageText').some((b) => b.text.startsWith('Положил')));
    const done = calls('editMessageText').find((b) => b.text.startsWith('Положил'));
    expect(done.text).toMatch(/^Положил 2 файла: Спор\.\n\nНе подошли: «c\.exe»/);
    expect(buttons(done).map((b) => b.text)).toEqual(['Открыть дело']);
    expect(await models.Document.count({ where: { clientCaseId: lease.id } })).toBe(2);
    let told = 0;
    for (let i = 0; i < 50 && !told; i += 1) { told = await models.Notification.count({ where: { userId: lawyer.id, type: 'case_document' } }); if (!told) await new Promise((r) => { setTimeout(r, 30); }); }
    await new Promise((r) => { setTimeout(r, 100); });
    expect(await models.Notification.count({ where: { userId: lawyer.id, type: 'case_document' } })).toBe(1); // два файла — одно уведомление

    // срок, поставленный клиентом на сайте, юрист видит сразу, а не за три дня до него
    const made = await request(app).post(`/api/client/cases/${lease.id}/deadlines`).set('Authorization', `Bearer ${tokenFor(anna)}`).send({ title: 'Ответ на претензию', dueAt: '2027-03-01T10:00:00+05:00' });
    expect(made.status).toBe(201);
    let deadline = null;
    for (let i = 0; i < 50 && !deadline; i += 1) { deadline = await models.Notification.findOne({ where: { userId: lawyer.id, type: 'case_deadline' } }); if (!deadline) await new Promise((r) => { setTimeout(r, 30); }); }
    expect(deadline).toMatchObject({ title: 'Клиент поставил срок по делу', metadata: { caseId: lease.id } });
    expect(deadline.message).toMatch(/Ответ на претензию — до 01\.03\.2027/);
  });

  test('/cases: дела клиента, ближайший срок первым; у юриста — дела с клиентами и кнопки в кабинет', async () => {
    const { makeLawyer } = require('./helpers');
    const anna = await person('anna@test.uz');
    expect((await hook(said('/cases'))).body.text).toBe('Дел пока нет. Пришлите документ или фото — заведу дело.');
    const a = await models.ClientCase.create({ clientId: anna.id, title: 'Спор' });
    await models.ClientCase.create({ clientId: anna.id, title: 'Аренда' });
    const c = await models.ClientCase.create({ clientId: anna.id, title: 'Долг' });
    await models.CaseDeadline.create({ clientCaseId: a.id, title: 'Ответ на иск', dueAt: new Date('2027-03-01T13:00:00Z') });
    await models.CaseDeadline.create({ clientCaseId: c.id, title: 'Вернуть расписку', dueAt: new Date('2027-01-10T13:00:00Z') });
    await models.CaseDeadline.create({ clientCaseId: c.id, title: 'Прошлый', dueAt: new Date('2026-01-10T13:00:00Z') });
    const list = (await hook(said('/cases'))).body;
    expect(list.text).toBe('Ваши дела, ближайший срок — первым:\n\n1. Долг\n   до 10.01.2027: Вернуть расписку\n\n2. Спор\n   до 01.03.2027: Ответ на иск\n\n3. Аренда\n   сроков нет');
    expect(list.reply_markup.inline_keyboard.map(([b]) => [b.text, b.web_app.url])).toEqual([
      ['Долг', `https://site.test/tg?to=/cases/${c.id}`], ['Спор', `https://site.test/tg?to=/cases/${a.id}`], ['Аренда', expect.stringContaining('/tg?to=/cases/')],
    ]);

    await anna.update({ telegramId: null });
    const law = await makeLawyer('law@test.uz');
    await (law.user || law).update({ telegramId: '77' });
    await models.Matter.create({ clientId: anna.id, lawyerId: (law.user || law).id, clientCaseId: a.id, title: 'Иск к работодателю', rate: 1, hoursFrom: 1, hoursTo: 2, status: 'active', caseSharedAt: new Date() });
    const mine = (await hook(said('/cases'))).body;
    expect(mine.text).toMatch(/^Ваши дела.*\n\n1\. Иск к работодателю · .+\n {3}до 01\.03\.2027: Ответ на иск$/s);
    expect(mine.reply_markup.inline_keyboard.map(([b]) => b.text)).toEqual(['Открыть кабинет', 'Сроки']);
  });

  test('подпись к файлу — первый вариант названия нового дела', async () => {
    await person('anna@test.uz');
    const asked = (await hook(sent({ caption: '  Договор аренды,   хочу расторгнуть ' }))).body;
    await press(buttons(asked).find((b) => b.text === 'Новое дело').callback_data);
    const naming = calls('editMessageText')[0];
    expect(naming.reply_markup.inline_keyboard.slice(0, 3).map((row) => row.map((b) => b.text))).toEqual([['«Договор аренды, хочу расторгнуть»'], ['«Договор аренды»'], ['Трудовой спор', 'Аренда']]);
  });

  test('новое дело: своё название сообщением, «назад» возвращает к выбору', async () => {
    const anna = await person('anna@test.uz');
    axios.post.mockImplementation(async (url) => ({ data: { result: url.endsWith('/getFile') ? { file_path: 'documents/file_1.pdf' } : url.endsWith('/sendMessage') ? { message_id: 9 } : true } }));
    const photo = (await hook(sent({ document: { file_id: 'F2', file_name: 'scan_001.pdf', file_size: 900 } }))).body;
    await press(buttons(photo).find((b) => b.text === 'Новое дело').callback_data);
    const naming = calls('editMessageText')[0];
    expect(naming.reply_markup.inline_keyboard[0].map((b) => b.text)).toEqual(['Трудовой спор', 'Аренда']); // «scan_001» темой не предлагаем
    // назад — снова список мест; «новое дело» ещё раз — снова вопрос
    await press(naming.reply_markup.inline_keyboard.at(-1)[0].callback_data);
    expect(calls('editMessageText')[1]).toMatchObject({ text: 'Куда положить «scan_001.pdf»?' });
    expect(buttons(calls('editMessageText')[1]).map((b) => b.text)).toEqual(['Новое дело', 'Просто в документы']);
    expect((await hook(said('просто текст'))).body.text).toMatch(/^Ответ со статьями закона даст elex/); // после «назад» текст — не название
    await press(buttons(calls('editMessageText')[1])[0].callback_data);

    expect((await hook(said('я'))).body.text).toBe('Название — от 2 до 120 знаков. Напишите ещё раз.');
    expect((await hook(said('  Спор   с соседом о заборе '))).status).toBe(200);
    await until(() => calls('editMessageText').some((b) => b.text.includes('в деле')));
    expect(calls('editMessageText').find((b) => b.text.startsWith('Новое дело:'))).toMatchObject({ text: 'Новое дело: «Спор с соседом о заборе».', message_id: 5, reply_markup: { inline_keyboard: [] } });
    expect(calls('sendMessage').at(-1)).toMatchObject({ text: 'Кладу «scan_001.pdf»…' });
    expect(calls('editMessageText').at(-1)).toMatchObject({ message_id: 9 });
    const made = await models.ClientCase.findOne({ where: { clientId: anna.id } });
    expect(made.title).toBe('Спор с соседом о заборе');
    expect(await models.Document.count({ where: { clientCaseId: made.id } })).toBe(1);
    // название больше не ждём: следующее сообщение — обычное
    expect((await hook(said('ещё текст'))).body.text).toMatch(/^Ответ со статьями закона даст elex/);
  });

  test('новое дело → справка для юриста: elex читает файл, справка в деле у клиента и у юриста с доступом', async () => {
    const { makeLawyer } = require('./helpers');
    const anna = await person('anna@test.uz');
    const asked = (await hook(sent())).body;
    await press(buttons(asked).find((b) => b.text === 'Новое дело').callback_data);
    // тот же вопрос становится «как назвать»: имя файла, темы по две в ряд, назад
    const naming = calls('editMessageText')[0];
    expect(naming.text).toMatch(/^Как назвать новое дело для «Договор аренды\.pdf»\?/);
    expect(naming.reply_markup.inline_keyboard.map((row) => row.map((b) => b.text))).toEqual([
      ['«Договор аренды»'], ['Трудовой спор', 'Аренда'], ['Долг', 'Семья'], ['Покупка и возврат', 'Штраф или проверка'], ['← Назад'],
    ]);
    expect(await models.ClientCase.count({ where: { clientId: anna.id } })).toBe(0); // пока не назвали — дела нет
    await press(naming.reply_markup.inline_keyboard[1][1].callback_data);
    await until(() => calls('editMessageText').some((b) => b.text.includes('в деле')));
    const made = await models.ClientCase.findOne({ where: { clientId: anna.id } });
    expect(made).toMatchObject({ title: 'Аренда', status: 'collecting_documents' });
    expect(calls('editMessageText').at(-1).text).toMatch(/^«Договор аренды\.pdf» в деле: Аренда\./);
    expect(await models.CaseAuditEvent.count({ where: { clientCaseId: made.id, eventType: 'case_created' } })).toBe(1);
    const doc = await models.Document.findOne({ where: { clientCaseId: made.id } });
    await doc.update({ aiAnalysis: { score: 70, risks: ['п. 1'] } }); // уже разобран: справка разбор не затирает

    // юрист ведёт это дело, клиент открыл ему материалы
    const law = await makeLawyer('law@test.uz');
    const lawyer = law.user || law;
    const matter = await models.Matter.create({ clientId: anna.id, lawyerId: lawyer.id, clientCaseId: made.id, title: 'Дело', rate: 1, hoursFrom: 1, hoursTo: 2, status: 'active', caseSharedAt: new Date() });

    const saved = calls('editMessageText').at(-1);
    expect((await press(saved.reply_markup.inline_keyboard[1][0].callback_data)).body).toMatchObject({ method: 'answerCallbackQuery' });
    await until(() => calls('sendMessage').length === 1);
    const purpose = calls('sendMessage')[0];
    expect(purpose.text).toBe('Для чего справка по «Договор аренды.pdf»?');
    expect(buttons(purpose).map((b) => b.text)).toEqual(['Понять самому', 'Для юриста', 'Ответить на него', 'Перед подписью', 'Для суда или госоргана']);

    const note = jest.spyOn(legalAi, 'documentNote').mockResolvedValue({
      documentType: 'Договор аренды', summary: 'Аренда квартиры на год.', points: ['п. 2: плата 3 000 000 сум'], dates: ['до 01.02.2027 внести залог'], todo: ['Проверить акт приёма'], questions: [], relevantLaws: [],
    });
    const edits = () => calls('editMessageText').filter((b) => /^(Готовлю|<b>Справка)/.test(b.text));
    expect((await press(buttons(purpose)[1].callback_data)).body).toMatchObject({ method: 'answerCallbackQuery' });
    // вопрос «для чего» сразу становится строкой «готовлю», а не исчезающей подсказкой
    await until(() => edits().length === 2);
    expect(edits()[0]).toMatchObject({ text: 'Готовлю справку по «Договор аренды.pdf»: для юриста. Это около минуты, пришлю сюда же.', reply_markup: { inline_keyboard: [] } });
    expect(note).toHaveBeenCalledWith({ path: doc.path, name: doc.name }, 'lawyer');
    const result = edits()[1];
    expect(result).toMatchObject({ parse_mode: 'HTML', message_id: 5 });
    expect(result.text).toBe('<b>Справка по «Договор аренды.pdf»</b>\nДля юриста · Договор аренды\n\nАренда квартиры на год.\n\n'
      + '<b>Главное</b>\n• п. 2: плата 3 000 000 сум\n\n<b>Сроки и суммы</b>\n• до 01.02.2027 внести залог\n\n<b>Что сделать</b>\n1. Проверить акт приёма\n\n'
      + 'Справка лежит в деле рядом с документом. Если вы открыли юристу материалы дела, он видит её там же.');
    // кнопка ведёт прямо к документам дела, где лежит справка
    expect(result.reply_markup.inline_keyboard[0][0].text).toBe('Поставить срок'); // в справке есть будущая дата
    expect(result.reply_markup.inline_keyboard[1][0]).toEqual({ text: 'Открыть справку в деле', web_app: { url: `https://site.test/tg?to=%2Fcases%2F${made.id}%23documents` } });
    await doc.reload();
    expect(doc.aiAnalysis).toMatchObject({ score: 70, notes: [{ purpose: 'lawyer', summary: 'Аренда квартиры на год.' }] });
    let told = 0;
    for (let i = 0; i < 50 && !told; i += 1) { told = await models.Notification.count({ where: { userId: lawyer.id, type: 'case_document', metadata: { matterId: matter.id } } }); if (!told) await new Promise((r) => { setTimeout(r, 30); }); }
    expect(told).toBe(1);
    expect(await models.CaseAuditEvent.count({ where: { clientCaseId: made.id, eventType: 'document_note' } })).toBe(1);

    // на сайте: клиент видит справку в деле, юрист — в материалах дела
    const mine = await request(app).get(`/api/client/cases/${made.id}`).set('Authorization', `Bearer ${tokenFor(anna)}`);
    expect(mine.body.documents[0].aiAnalysis.notes[0].purpose).toBe('lawyer');
    const shared = await request(app).get(`/api/matters/${matter.id}/case`).set('Authorization', `Bearer ${tokenFor(lawyer)}`);
    expect(shared.body.documents[0]).toMatchObject({ name: 'Договор аренды.pdf', notes: [{ purpose: 'lawyer', todo: ['Проверить акт приёма'] }] });
    expect(shared.body.documents[0].aiAnalysis).toBeUndefined();

    // та же цель ещё раз — готовая справка, elex второй раз не зовём
    await press(buttons(purpose)[1].callback_data);
    await until(() => edits().length === 3);
    expect(edits()[2].text).toBe(result.text);
    expect(note).toHaveBeenCalledTimes(1);

    // «Поставить срок»: дата из справки отдельным сообщением, нажатие кладёт срок в дело с напоминаниями
    await press(result.reply_markup.inline_keyboard[0][0].callback_data);
    await until(() => calls('sendMessage').some((b) => b.text.startsWith('Какую дату')));
    const ask = calls('sendMessage').find((b) => b.text.startsWith('Какую дату'));
    expect(ask.text).toMatch(/^Какую дату поставить сроком в дело «Аренда»\?/);
    expect(buttons(ask).map((b) => b.text)).toEqual(['до 01.02.2027 внести залог']);
    await press(buttons(ask)[0].callback_data);
    await press(buttons(ask)[0].callback_data); // второй раз — второй срок не ставит
    const deadlines = await models.CaseDeadline.findAll({ where: { clientCaseId: made.id }, include: [{ model: models.DeadlineReminder, as: 'reminders' }] });
    expect(deadlines).toHaveLength(1);
    expect(deadlines[0]).toMatchObject({ title: 'до 01.02.2027 внести залог', source: 'document', status: 'pending', timezone: 'Asia/Tashkent' });
    expect(deadlines[0].dueAt.toISOString()).toBe('2027-02-01T13:00:00.000Z');
    expect(deadlines[0].reminders.map((r) => r.intervalMinutes).sort()).toEqual([1440, 4320]);
    expect(await models.CaseAuditEvent.count({ where: { clientCaseId: made.id, eventType: 'deadline_created' } })).toBe(1);
    const answered = calls('editMessageText').filter((b) => /^(Срок в деле|Этот срок)/.test(b.text)).map((b) => b.text);
    expect(answered).toEqual([
      'Срок в деле «Аренда»: до 01.02.2027 внести залог. Напомню за три дня и за день до 01.02.2027.',
      'Этот срок уже стоит в деле «Аренда»: до 01.02.2027 внести залог.',
    ]);
  });

  test('даты для срока читает код: явная будущая дата, словами тоже; 31.02 и прошлое — нет', () => {
    const { datesOf } = require('../src/services/telegramFiles');
    const now = new Date('2026-12-21T10:00:00+05:00');
    const got = datesOf({ dates: ['ответ до 05.01.2027', 'суд 1 марта 2027 года', 'оплата 31.02.2027', 'было 01.12.2026', 'сумма 3 000 000 сум'] }, now);
    expect(got.map((d) => [d.i, d.label])).toEqual([[0, '05.01.2027'], [1, '01.03.2027']]);
    expect(datesOf({}, now)).toEqual([]);
  });

  test('справка без дела честно говорит, где она; сбой возвращает вопрос', async () => {
    const anna = await person('anna@test.uz');
    const doc = await models.Document.create({ userId: anna.id, name: 'a.pdf', type: 'PDF', size: 1, path: '/nope', status: 'pending' });
    jest.spyOn(legalAi, 'documentNote').mockRejectedValue(new Error('elex down'));
    jest.spyOn(legalAi, 'documentNote').mockResolvedValueOnce({ summary: 'A < B & C' });
    await press(`p:${doc.id}:reply`); // документ без дела: справка честно говорит, что на сайте её пока не видно; < и & не ломают HTML
    await until(() => calls('editMessageText').some((b) => b.text.includes('A &lt; B &amp; C')));
    expect(calls('editMessageText').at(-1).text).toContain('Документ не в деле');
    expect(calls('editMessageText').at(-1).reply_markup.inline_keyboard[0][0].web_app.url).toBe('https://site.test/tg?to=/documents');
    await reserveAi(anna.id); // из трёх бесплатных: одно ушло на справку выше, одно сейчас — остаётся последнее
    await press(`p:${doc.id}:self`);
    await until(() => calls('editMessageText').some((b) => b.text.startsWith('Не получилось')));
    expect((await reserveAi(anna.id)).ok).toBe(true); // неудачная справка вопрос вернула
    expect((await reserveAi(anna.id)).ok).toBe(false);
    expect((await doc.reload()).aiAnalysis.notes.map((n) => n.purpose)).toEqual(['reply']);
    expect((await press(`p:${doc.id}:hack`)).body).toMatchObject({ show_alert: true });
  });

  test('бесплатные разборы кончились — вопрос не списывается, ИИ не зовём', async () => {
    const anna = await person('anna@test.uz');
    for (let i = 0; i < 3; i += 1) await reserveAi(anna.id);
    const doc = await models.Document.create({ userId: anna.id, name: 'a.pdf', type: 'PDF', size: 1, path: '/nope', status: 'pending' });
    const analyze = jest.spyOn(legalAi, 'analyzeDocument');
    const { body } = await press(`a:${doc.id}`);
    expect(body).toMatchObject({ show_alert: true });
    expect(body.text).toContain('кончились');
    expect(analyze).not.toHaveBeenCalled();
  });

  test('подменённый файл, чужой формат, большой файл, неподключённый человек', async () => {
    const anna = await person('anna@test.uz');
    axios.get.mockResolvedValue({ data: Buffer.from('MZ not a pdf') });
    const kept = () => (fs.existsSync(process.env.UPLOAD_DIR) ? fs.readdirSync(process.env.UPLOAD_DIR).filter((f) => f.startsWith('tg-')).length : 0);
    const before = kept();
    const asked = (await hook(sent())).body;
    await press(buttons(asked).at(-1).callback_data);
    await until(() => calls('editMessageText').some((b) => b.text.includes('не подойдёт')));
    expect(await models.Document.count()).toBe(0);
    expect(kept()).toBe(before); // подменённый файл на диске не остался
    expect((await hook(sent({ document: { file_id: 'F', file_name: 'virus.exe', file_size: 10 } }))).body.text).toContain('не подойдёт');
    expect((await hook(sent({ document: { file_id: 'F', file_name: 'big.pdf', file_size: 50e6 } }))).body.text).toContain('больше 10 МБ');
    await anna.update({ telegramId: null });
    expect((await hook(sent())).body.text).toContain('подключите аккаунт');
  });

  test('дело закрыли между вопросом и нажатием — в него не кладём', async () => {
    const anna = await person('anna@test.uz');
    const lease = await models.ClientCase.create({ clientId: anna.id, title: 'Спор' });
    const asked = (await hook(sent())).body;
    await lease.update({ status: 'closed' });
    await press(buttons(asked)[0].callback_data);
    await until(() => calls('editMessageText').some((b) => b.text.includes('закрыто')));
    expect(await models.Document.count()).toBe(0);
  });

  test('чужая кнопка не срабатывает', async () => {
    await person('anna@test.uz');
    const asked = (await hook(sent())).body;
    expect((await press(buttons(asked)[0].callback_data, 99)).body.text).toContain('устарела');
    expect(await models.Document.count()).toBe(0);
  });

  test('юрист: фото кладётся в документы консультации, клиент получает уведомление', async () => {
    const { makeLawyer } = require('./helpers');
    const lawyer = await person('law@test.uz', makeLawyer);
    const client = await makeClient('cl@test.uz');
    await client.update({ name: 'Азиз Каримов' });
    const consultation = await models.Consultation.create({ clientId: client.id, lawyerId: lawyer.id, type: 'video', status: 'accepted', question: 'q' });
    await models.Consultation.create({ clientId: client.id, lawyerId: lawyer.id, type: 'video', status: 'completed', question: 'old' });
    axios.post.mockImplementation(async (url) => ({ data: { result: url.endsWith('/getFile') ? { file_path: 'photos/p.jpg' } : true } }));
    axios.get.mockResolvedValue({ data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]) });
    const asked = (await hook(said(undefined, { date: 1766300000, photo: [{ file_id: 'small', file_size: 10 }, { file_id: 'big', file_size: 900 }] }))).body;
    expect(buttons(asked).map((b) => b.text)).toEqual(['Азиз Каримов', 'В мои документы']);
    await press(buttons(asked)[0].callback_data);
    await until(() => calls('editMessageText').some((b) => b.text.includes('в деле')));
    expect(calls('getFile')[0]).toEqual({ file_id: 'big' });
    const doc = await models.CaseDocument.findOne({ where: { consultationId: consultation.id } });
    expect(doc.name).toMatch(/^Фото 2025-12-21\.jpg$/);
    // уведомление уходит без ожидания: ждём его, а не считаем сразу
    let told = 0;
    for (let i = 0; i < 50 && !told; i += 1) { told = await models.Notification.count({ where: { userId: client.id, type: 'case_document' } }); if (!told) await new Promise((r) => { setTimeout(r, 30); }); }
    expect(told).toBe(1);
  });
});
