const crypto = require('crypto');
const axios = require('axios');
const { Op, UniqueConstraintError } = require('sequelize');
const logger = require('../config/logger');
const { getRedis } = require('../config/redis');
const { User, Notification, Message } = require('../models');

// Бот eMaslaXat: отвечает на команды, открывает сайт внутри Telegram, привязывает аккаунт и присылает уведомления.
// Без TELEGRAM_BOT_TOKEN всё молчит.

const token = () => process.env.TELEGRAM_BOT_TOKEN || '';
const site = () => String(process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/$/, '');
const enabled = () => Boolean(token() && /^https:\/\//.test(site())); // кнопку мини-приложения Telegram принимает только с https

// Без своей переменной секрет выводится из токена: сам токен по нему не узнать
const webhookSecret = () => process.env.TELEGRAM_WEBHOOK_SECRET || crypto.createHmac('sha256', token()).update('emaslaxat-webhook').digest('hex');

async function call(method, body) {
  try {
    const { data } = await axios.post(`https://api.telegram.org/bot${token()}/${method}`, body, { timeout: 8000 });
    return data.result;
  } catch (err) {
    // Без адреса запроса: в нём токен
    const said = err.response?.data;
    throw Object.assign(new Error(`Telegram ${method}: ${said?.description || err.code || 'error'}`), { status: err.response?.status, code: err.code, retryAfter: said?.parameters?.retry_after });
  }
}

const TEXT = {
  ru: {
    hello: (name) => `Здравствуйте${name ? `, ${name}` : ''}!\n\neMaslaXat помогает с юридическими вопросами в Узбекистане:\n• спросить ИИ и получить ответ со ссылками на законы\n• проверить договор\n• записаться к юристу\n\nОткройте приложение кнопкой ниже, пароль не нужен. Сюда же придут напоминания о встречах, сроках и счетах.`,
    other: 'Вопросы я принимаю в приложении: там видны статьи закона и ваши документы. В этом чате только уведомления.',
    app: 'Приложение откроется кнопкой ниже.',
    settings: 'В настройках можно выбрать, о чём вам писать, или отключить Telegram.',
    help: '/app — открыть приложение\n/settings — выбрать уведомления\n\nЧтобы связать бота с вашим аккаунтом, откройте на сайте «Настройки» и нажмите «Подключить» рядом с Telegram.',
    linked: (who) => `Аккаунт подключён: ${who}. Уведомления будут приходить сюда.`,
    expired: 'Ссылка уже не действует. Откройте «Настройки» на сайте и нажмите «Подключить» ещё раз.',
    open: 'Открыть eMaslaXat', lawyer: 'Я юрист', toSettings: 'Открыть настройки',
    commands: { start: 'Начать', app: 'Открыть приложение', settings: 'Настроить уведомления', help: 'Что умеет бот' },
  },
  uz: {
    hello: (name) => `Assalomu alaykum${name ? `, ${name}` : ''}!\n\neMaslaXat O‘zbekistondagi yuridik savollarda yordam beradi:\n• AIdan so‘rash va qonunlarga havolali javob olish\n• shartnomani tekshirish\n• yuristga yozilish\n\nIlovani quyidagi tugma orqali oching, parol kerak emas. Uchrashuv, muddat va hisoblar haqidagi eslatmalar ham shu yerga keladi.`,
    other: 'Savollarni ilovada qabul qilaman: u yerda qonun moddalari va hujjatlaringiz ko‘rinadi. Bu chatda faqat bildirishnomalar.',
    app: 'Ilova quyidagi tugma orqali ochiladi.',
    settings: 'Sozlamalarda nima haqida yozishimni tanlashingiz yoki Telegramni uzib qo‘yishingiz mumkin.',
    help: '/app — ilovani ochish\n/settings — bildirishnomalarni tanlash\n\nBotni akkauntingizga ulash uchun saytda «Sozlamalar»ni oching va Telegram yonidagi «Ulash» tugmasini bosing.',
    linked: (who) => `Akkaunt ulandi: ${who}. Bildirishnomalar shu yerga keladi.`,
    expired: 'Havola endi ishlamaydi. Saytda «Sozlamalar»ni ochib, «Ulash» tugmasini yana bosing.',
    open: 'eMaslaXatni ochish', lawyer: 'Men yuristman', toSettings: 'Sozlamalarni ochish',
    commands: { start: 'Boshlash', app: 'Ilovani ochish', settings: 'Bildirishnomalarni sozlash', help: 'Bot nima qila oladi' },
  },
  en: {
    hello: (name) => `Hello${name ? `, ${name}` : ''}!\n\neMaslaXat helps with legal questions in Uzbekistan:\n• ask the AI and get an answer with links to the law\n• check a contract\n• book a lawyer\n\nOpen the app with the button below, no password needed. Reminders about meetings, deadlines and invoices will arrive here too.`,
    other: 'Please ask your questions in the app: it shows the articles of law and your documents. This chat is for notifications only.',
    app: 'Open the app with the button below.',
    settings: 'In the settings you can choose what to be notified about or disconnect Telegram.',
    help: '/app — open the app\n/settings — choose notifications\n\nTo link the bot to your account, open Settings on the website and press Connect next to Telegram.',
    linked: (who) => `Account connected: ${who}. Notifications will arrive here.`,
    expired: 'This link no longer works. Open Settings on the website and press Connect again.',
    open: 'Open eMaslaXat', lawyer: 'I am a lawyer', toSettings: 'Open settings',
  },
};
const textFor = (code) => TEXT[String(code || '').slice(0, 2)] || TEXT.ru;
const opens = (text, path) => ({ text, web_app: { url: `${site()}${path}` } });

// ── Привязка аккаунта ──

const REFUSED = {
  ADMIN: [403, 'К аккаунту администратора Telegram не привязывается'],
  OTHER: [409, 'К вашему аккаунту уже привязан другой Telegram'],
  TAKEN: [409, 'Этот Telegram уже привязан к другому аккаунту'],
};

/** Привязывает Telegram к человеку. Отказ — исключение с status и текстом для человека. */
async function bind(userId, telegramId) {
  const refuse = (why) => { throw Object.assign(new Error(REFUSED[why][1]), { status: REFUSED[why][0], refused: true }); };
  const user = await User.findByPk(userId);
  if (user.role === 'admin') refuse('ADMIN');
  if (user.telegramId && user.telegramId !== telegramId) refuse('OTHER');
  if (await User.findOne({ where: { telegramId, id: { [Op.ne]: user.id } } })) refuse('TAKEN');
  try {
    return await user.update({ telegramId, telegramBlockedAt: null });
  } catch (err) {
    if (err instanceof UniqueConstraintError) refuse('TAKEN'); // одновременно привязали к другому
    throw err;
  }
}

const LINK_TTL = 10 * 60;
const linkKey = (code) => `tg:link:${crypto.createHash('sha256').update(code).digest('hex')}`;

/** Одноразовая ссылка на бота на 10 минут; null — выдать нельзя. */
async function createLink(userId) {
  const redis = getRedis();
  const name = process.env.TELEGRAM_BOT_USERNAME;
  if (!redis || !enabled() || !name) return null;
  const code = crypto.randomBytes(24).toString('base64url');
  await redis.set(linkKey(code), userId, { EX: LINK_TTL });
  return `https://t.me/${name}?start=link_${code}`;
}

// Кого подключили, видно в ответе: чужую ссылку, открытую по ошибке, человек заметит сразу
const masked = (email) => (/@telegram\.local$/.test(email) ? 'eMaslaXat' : email.replace(/^(.{2})[^@]*/, '$1***'));

async function acceptLink(code, telegramId, t) {
  const redis = getRedis();
  const userId = redis && await redis.getDel(linkKey(code));
  if (!userId) return t.expired;
  try {
    return t.linked(masked((await bind(userId, telegramId)).email));
  } catch (err) {
    if (err.refused) return err.message;
    throw err;
  }
}

/** Ответ на сообщение человека или null. Уходит прямо в ответе на вебхук, текст людей нигде не сохраняем. */
async function reply(update) {
  const message = update?.message;
  if (message?.chat?.type !== 'private' || !message.from?.id) return null;
  const t = textFor(message.from.language_code);
  const telegramId = String(message.from.id);
  const [, command, arg] = /^\/([a-z]+)(?:@\w+)?(?:\s+(\S+))?/.exec(message.text || '') || [];
  const answer = (text, ...buttons) => ({ method: 'sendMessage', chat_id: message.chat.id, text, reply_markup: { inline_keyboard: buttons.map((b) => [b]) } });

  if (command === 'start') {
    // Человек снова открыл бота — писать ему опять можно
    await User.update({ telegramBlockedAt: null }, { where: { telegramId, telegramBlockedAt: { [Op.ne]: null } } });
    if (arg?.startsWith('link_')) return answer(await acceptLink(arg.slice(5), telegramId, t), opens(t.open, '/tg'));
    return answer(t.hello(String(message.from.first_name || '').slice(0, 60)), opens(t.open, '/tg'), opens(t.lawyer, '/tg?role=lawyer'));
  }
  if (command === 'settings') return answer(t.settings, opens(t.toSettings, '/tg?open=settings'));
  if (command === 'app' || command === 'help') return answer(t[command], opens(t.open, '/tg'));
  return answer(t.other, opens(t.open, '/tg'));
}

// ── Уведомления: очередь в Redis, отметка об отправке в базе ──

const QUEUE = 'tg:queue';
const UNREAD_FOR = 5 * 60 * 1000; // о сообщении в чате пишем, только если его не прочитали за это время
// Дольше не пытаемся: напоминание «через 15 минут» скоро станет неправдой, остальное нужно и через день
const giveUp = (type) => (type === 'consultation_reminder' ? 10 : 24 * 60) * 60 * 1000;

/** Какой выключатель в настройках отвечает за уведомление. */
const switchFor = (type) => {
  if (type === 'chat_message') return 'telegramMessages';
  if (/payment|invoice|withdrawal/.test(type)) return 'telegramPayments';
  if (/booking|consultation|zoom|meeting|attendance|no_show/.test(type)) return 'telegramMeetings';
  return 'telegramCases';
};

/** Прочитано, или про этот чат уже писали и человек туда ещё не заходил — второй раз не беспокоим. */
async function chatWaits({ id, userId, metadata }) {
  const unread = async (messageId) => Boolean(messageId && await Message.count({ where: { id: messageId, isRead: false } }));
  if (!await unread(metadata?.messageId)) return false;
  const told = await Notification.findOne({
    where: { userId, type: 'chat_message', id: { [Op.ne]: id }, telegramSentAt: { [Op.ne]: null }, metadata: { consultationId: metadata.consultationId } },
    order: [['telegramSentAt', 'DESC']],
  });
  return !told || !await unread(told.metadata.messageId);
}

/** Отправляет одно уведомление. Вернёт, через сколько мс повторить; 0 — больше не нужно. */
async function deliver(id) {
  const n = await Notification.findByPk(id);
  if (!n || n.telegramSentAt || n.isRead || Date.now() - n.createdAt > giveUp(n.type)) return 0;
  const user = await User.findByPk(n.userId, { attributes: ['id', 'telegramId', 'telegramBlockedAt', 'settings'] });
  if (!user?.telegramId || user.telegramBlockedAt || user.settings?.telegramNotifications === false || user.settings?.[switchFor(n.type)] === false) return 0;
  if (n.type === 'chat_message' && !await chatWaits(n)) return 0;

  // Сначала отметка, потом отправка: два сервера одно и то же не пришлют. Цена: сервер упал ровно между ними — в Telegram не придёт, на сайте уведомление останется
  const [mine] = await Notification.update({ telegramSentAt: new Date() }, { where: { id, telegramSentAt: null } });
  if (!mine) return 0;
  try {
    // Подробностей дела в Telegram не отправляем: только заголовок и кнопка
    await call('sendMessage', { chat_id: user.telegramId, text: n.title, reply_markup: { inline_keyboard: [[opens(TEXT.ru.open, `/tg?n=${id}`)]] } });
    return 0;
  } catch (err) {
    const blocked = err.status === 403 || (err.status === 400 && /chat not found/.test(err.message));
    const again = err.status === 429 || err.status >= 500 || ['ENOTFOUND', 'ECONNREFUSED', 'EAI_AGAIN'].includes(err.code);
    logger.warn(`[Telegram] ${err.message}`);
    if (blocked) await user.update({ telegramBlockedAt: new Date() });
    // Обрыв по времени не повторяем: сообщение могло дойти, а дубль хуже пропуска
    if (blocked || again) await Notification.update({ telegramSentAt: null }, { where: { id } });
    return again ? (err.retryAfter || 30) * 1000 : 0;
  }
}

async function enqueue({ id, type }, delay = type === 'chat_message' ? UNREAD_FOR : 0) {
  if (!enabled()) return;
  const redis = getRedis();
  if (redis) { await redis.zAdd(QUEUE, { score: Date.now() + delay, value: id }); return; }
  // shortcut: без Redis очередь живёт в памяти процесса и пропадает при перезапуске
  setTimeout(() => deliver(id).then((wait) => wait && enqueue({ id, type }, wait)).catch((e) => logger.error(`[Telegram] ${e.message}`)), delay).unref();
}

let draining = false;
/** Разобрать то, чей срок подошёл. Из очереди убираем после обработки: остальное перезапуск сервера переживёт. */
async function drain() {
  const redis = getRedis();
  if (!redis || draining) return;
  draining = true;
  try {
    for (const id of await redis.zRangeByScore(QUEUE, 0, Date.now(), { LIMIT: { offset: 0, count: 100 } })) {
      const wait = await deliver(id);
      if (wait) await redis.zAdd(QUEUE, { score: Date.now() + wait, value: id });
      else await redis.zRem(QUEUE, id);
    }
  } finally { draining = false; }
}

/** При старте боевого сервера: разбор очереди, адрес для сообщений, команды и кнопка меню. */
async function start() {
  const host = process.env.PUBLIC_API_URL || (process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`);
  if (process.env.NODE_ENV !== 'production' || !enabled()) return;
  setInterval(() => drain().catch((e) => logger.error(`[Telegram] ${e.message}`)), 5000).unref();
  if (!host) return;
  await call('setWebhook', { url: `${host.replace(/\/$/, '')}/api/telegram/webhook`, secret_token: webhookSecret(), allowed_updates: ['message'] });
  await call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'eMaslaXat', web_app: { url: `${site()}/tg` } } });
  const commands = (lang) => Object.entries(TEXT[lang].commands).map(([command, description]) => ({ command, description }));
  await call('setMyCommands', { commands: commands('ru') });
  await call('setMyCommands', { commands: commands('uz'), language_code: 'uz' });
  logger.info('[Telegram] bot ready');
}

module.exports = { webhookSecret, reply, enqueue, drain, deliver, start, enabled, bind, createLink, switchFor };
