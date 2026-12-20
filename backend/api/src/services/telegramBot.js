const crypto = require('crypto');
const axios = require('axios');
const logger = require('../config/logger');

// Бот eMaslaXat: отвечает на /start, открывает сайт внутри Telegram и присылает уведомления.
// Без TELEGRAM_BOT_TOKEN всё молчит.

const token = () => process.env.TELEGRAM_BOT_TOKEN || '';
const site = () => String(process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/$/, '');
const enabled = () => Boolean(token() && /^https:\/\//.test(site())); // кнопку мини-приложения Telegram принимает только с https

// Секрет вебхука выводится из токена: отдельной переменной заводить не нужно, а сам токен по нему не узнать
const webhookSecret = () => crypto.createHmac('sha256', token()).update('emaslaxat-webhook').digest('hex');

async function call(method, body) {
  try {
    const { data } = await axios.post(`https://api.telegram.org/bot${token()}/${method}`, body, { timeout: 8000 });
    return data.result;
  } catch (err) {
    // Без адреса запроса: в нём токен
    throw new Error(`Telegram ${method}: ${err.response?.data?.description || err.code || 'error'}`);
  }
}

const TEXT = {
  ru: {
    hello: (name) => `Здравствуйте${name ? `, ${name}` : ''}!\n\neMaslaXat помогает с юридическими вопросами в Узбекистане:\n• спросить ИИ и получить ответ со ссылками на законы\n• проверить договор\n• записаться к юристу\n\nОткройте приложение кнопкой ниже, пароль не нужен. Сюда же придут напоминания о встречах, сроках и счетах.`,
    other: 'Вопросы я принимаю в приложении: там видны статьи закона и ваши документы. В этом чате только уведомления.',
    open: 'Открыть eMaslaXat', lawyer: 'Я юрист',
  },
  uz: {
    hello: (name) => `Assalomu alaykum${name ? `, ${name}` : ''}!\n\neMaslaXat O‘zbekistondagi yuridik savollarda yordam beradi:\n• AIdan so‘rash va qonunlarga havolali javob olish\n• shartnomani tekshirish\n• yuristga yozilish\n\nIlovani quyidagi tugma orqali oching, parol kerak emas. Uchrashuv, muddat va hisoblar haqidagi eslatmalar ham shu yerga keladi.`,
    other: 'Savollarni ilovada qabul qilaman: u yerda qonun moddalari va hujjatlaringiz ko‘rinadi. Bu chatda faqat bildirishnomalar.',
    open: 'eMaslaXatni ochish', lawyer: 'Men yuristman',
  },
  en: {
    hello: (name) => `Hello${name ? `, ${name}` : ''}!\n\neMaslaXat helps with legal questions in Uzbekistan:\n• ask the AI and get an answer with links to the law\n• check a contract\n• book a lawyer\n\nOpen the app with the button below, no password needed. Reminders about meetings, deadlines and invoices will arrive here too.`,
    other: 'Please ask your questions in the app: it shows the articles of law and your documents. This chat is for notifications only.',
    open: 'Open eMaslaXat', lawyer: 'I am a lawyer',
  },
};
const textFor = (code) => TEXT[String(code || '').slice(0, 2)] || TEXT.ru;
const opens = (text, path) => ({ text, web_app: { url: `${site()}${path}` } });

/** Ответ на сообщение человека или null. Уходит прямо в ответе на вебхук, текст людей нигде не сохраняем. */
function reply(update) {
  const message = update?.message;
  if (message?.chat?.type !== 'private') return null;
  const t = textFor(message.from?.language_code);
  const start = /^\/(start|help)\b/.test(message.text || '');
  return {
    method: 'sendMessage',
    chat_id: message.chat.id,
    text: start ? t.hello(String(message.from?.first_name || '').slice(0, 60)) : t.other,
    reply_markup: { inline_keyboard: [[opens(t.open, '/tg')], ...(start ? [[opens(t.lawyer, '/tg?role=lawyer')]] : [])] },
  };
}

/** Уведомление человеку. Подробностей дела в Telegram не отправляем: только заголовок и кнопка. */
async function notify(telegramId, { id, title }) {
  if (!enabled()) return;
  // shortcut: без очереди и повторов, при рассылках больше 30 сообщений в секунду Telegram начнёт отказывать
  await call('sendMessage', { chat_id: telegramId, text: title, reply_markup: { inline_keyboard: [[opens(TEXT.ru.open, `/tg?n=${id}`)]] } });
}

/** При старте боевого сервера: сказать Telegram, куда слать сообщения, и поставить кнопку меню. */
async function start() {
  const host = process.env.PUBLIC_API_URL || (process.env.RAILWAY_PUBLIC_DOMAIN && `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`);
  if (process.env.NODE_ENV !== 'production' || !enabled() || !host) return;
  await call('setWebhook', { url: `${host.replace(/\/$/, '')}/api/telegram/webhook`, secret_token: webhookSecret(), allowed_updates: ['message'] });
  await call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'eMaslaXat', web_app: { url: `${site()}/tg` } } });
  await call('setMyCommands', { commands: [{ command: 'start', description: 'Открыть eMaslaXat' }] });
  logger.info('[Telegram] bot ready');
}

module.exports = { webhookSecret, reply, notify, start, enabled };
