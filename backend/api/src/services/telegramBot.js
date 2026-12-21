const crypto = require('crypto');
const axios = require('axios');
const { Op, UniqueConstraintError } = require('sequelize');
const logger = require('../config/logger');
const { getRedis } = require('../config/redis');
const { User, Notification, Message } = require('../models');
const files = require('./telegramFiles');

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
    other: 'Вопросы я принимаю в приложении: там видны статьи закона и ваши документы. Сюда можно прислать файл — положу его в дело.',
    needLink: 'Чтобы класть файлы в ваше досье, подключите аккаунт: «Настройки» → Telegram → «Подключить».',
    badType: 'Такой файл не подойдёт. Пришлите PDF, Word, TXT или фото.',
    tooBig: (mb) => `Файл больше ${mb} МБ. Загрузите его на сайте или пришлите частями.`,
    noFiles: 'Сейчас не получается принять файл. Загрузите его в приложении.',
    where: (name) => `Куда положить «${name}»?`,
    noCase: 'Просто в документы', myDocs: 'В мои документы', docsPlace: 'документы',
    saving: (name) => `Кладу «${name}»…`,
    saved: (name, place) => `«${name}» в деле: ${place}.`,
    next: 'Разобрать — найти риски. Справка — коротко о главном для того, кому она нужна.',
    newCase: 'Новое дело',
    askName: (name) => `Как назвать новое дело для «${name}»?\n\nВыберите тему или напишите своё название сообщением, например «Спор с соседом о заборе».`,
    topics: ['Трудовой спор', 'Аренда', 'Долг', 'Семья', 'Покупка и возврат', 'Штраф или проверка'],
    back: '← Назад',
    namedAs: (title) => `Новое дело: «${title}».`,
    nameBad: 'Название — от 2 до 120 знаков. Напишите ещё раз.',
    analyze: 'Разобрать', note: 'Сделать справку',
    notePurpose: (name) => `Для чего справка по «${name}»?`,
    purposes: { self: 'Понять самому', lawyer: 'Для юриста', reply: 'Ответить на него', sign: 'Перед подписью', court: 'Для суда или госоргана' },
    noting: 'Готовлю справку, это около минуты. Пришлю сюда.',
    noteTitle: (name) => `Справка по «${name}»`,
    noteParts: { points: 'Главное', dates: 'Сроки и суммы', todo: 'Что сделать', questions: 'Что выяснить' },
    noteSaved: 'Справка лежит в деле рядом с документом. Если вы открыли юристу материалы дела, он видит её там же.',
    noteLoose: 'Документ не в деле, поэтому справка пока только здесь. Откройте дело на сайте и нажмите «Связать существующее» — справка появится в деле вместе с документом.',
    notingFor: (purpose, name) => `Готовлю справку по «${name}»: ${purpose.toLowerCase()}. Это около минуты, пришлю сюда же.`,
    openNote: 'Открыть справку в деле',
    setDeadline: 'Поставить срок',
    whichDate: (title) => `Какую дату поставить сроком в дело «${title}»?\n\nНапомню за три дня и за день — здесь и на сайте. Если вы открыли юристу материалы дела, напоминание получит и он.`,
    deadlineSet: (text, date, title) => `Срок в деле «${title}»: ${text}. Напомню за три дня и за день до ${date}.`,
    deadlineThere: (text, date, title) => `Этот срок уже стоит в деле «${title}»: ${text}.`,
    noDates: 'В справке нет даты, которую можно поставить сроком. Срок можно добавить в деле на сайте.',
    openCase: 'Открыть дело',
    analyzing: 'Разбираю, это около минуты. Пришлю сюда.',
    result: (name, r) => `«${name}»${r.documentType ? `: ${r.documentType}` : ''}. Риск: ${r.risk || '—'}, оценка ${r.score ?? '—'} из 100.`,
    more: (n) => `и ещё ${n} — в приложении`,
    limit: 'Бесплатные разборы на сегодня кончились. Завтра будут снова, а с подпиской — без ограничений.',
    stale: 'Кнопка устарела. Пришлите файл ещё раз.',
    placeGone: 'Это дело уже закрыто или недоступно. Пришлите файл ещё раз.',
    full: 'Место для документов закончилось. Удалите лишнее в приложении.',
    failed: 'Не получилось. Попробуйте ещё раз или загрузите файл в приложении.',
    app: 'Приложение откроется кнопкой ниже.',
    settings: 'В настройках можно выбрать, о чём вам писать, или отключить Telegram.',
    help: '/app — открыть приложение\n/settings — выбрать уведомления\n\nПришлите сюда файл или фото — положу в нужное дело.\n\nЧтобы связать бота с вашим аккаунтом, откройте на сайте «Настройки» и нажмите «Подключить» рядом с Telegram.',
    linked: (who) => `Аккаунт подключён: ${who}. Уведомления будут приходить сюда.`,
    expired: 'Ссылка уже не действует. Откройте «Настройки» на сайте и нажмите «Подключить» ещё раз.',
    open: 'Открыть eMaslaXat', lawyer: 'Я юрист', toSettings: 'Открыть настройки',
    commands: { start: 'Начать', app: 'Открыть приложение', settings: 'Настроить уведомления', help: 'Что умеет бот' },
  },
  uz: {
    hello: (name) => `Assalomu alaykum${name ? `, ${name}` : ''}!\n\neMaslaXat O‘zbekistondagi yuridik savollarda yordam beradi:\n• AIdan so‘rash va qonunlarga havolali javob olish\n• shartnomani tekshirish\n• yuristga yozilish\n\nIlovani quyidagi tugma orqali oching, parol kerak emas. Uchrashuv, muddat va hisoblar haqidagi eslatmalar ham shu yerga keladi.`,
    other: 'Savollarni ilovada qabul qilaman: u yerda qonun moddalari va hujjatlaringiz ko‘rinadi. Bu yerga fayl yuborsangiz, uni ishga qo‘yaman.',
    needLink: 'Fayllarni dosyengizga qo‘yish uchun akkauntni ulang: «Sozlamalar» → Telegram → «Ulash».',
    badType: 'Bunday fayl mos kelmaydi. PDF, Word, TXT yoki rasm yuboring.',
    tooBig: (mb) => `Fayl ${mb} MB dan katta. Uni saytda yuklang yoki qismlarga bo‘lib yuboring.`,
    noFiles: 'Hozir faylni qabul qila olmayapman. Uni ilovada yuklang.',
    where: (name) => `«${name}» qayerga qo‘yilsin?`,
    noCase: 'Shunchaki hujjatlarga', myDocs: 'Hujjatlarimga', docsPlace: 'hujjatlar',
    saving: (name) => `«${name}» qo‘yilmoqda…`,
    saved: (name, place) => `«${name}» ishda: ${place}.`,
    next: 'Tahlil — xavflarni topish. Ma’lumotnoma — kerakli kishi uchun asosiylari qisqacha.',
    newCase: 'Yangi ish',
    askName: (name) => `«${name}» uchun yangi ish qanday nomlansin?\n\nMavzuni tanlang yoki o‘z nomingizni xabar qilib yozing, masalan «Qo‘shni bilan devor nizosi».`,
    topics: ['Mehnat nizosi', 'Ijara', 'Qarz', 'Oila', 'Xarid va qaytarish', 'Jarima yoki tekshiruv'],
    back: '← Orqaga',
    namedAs: (title) => `Yangi ish: «${title}».`,
    nameBad: 'Nom 2 dan 120 belgigacha bo‘lsin. Qayta yozing.',
    analyze: 'Tahlil qilish', note: 'Ma’lumotnoma tayyorlash',
    notePurpose: (name) => `«${name}» bo‘yicha ma’lumotnoma nima uchun?`,
    purposes: { self: 'O‘zim tushunishim uchun', lawyer: 'Yurist uchun', reply: 'Unga javob berish', sign: 'Imzolashdan oldin', court: 'Sud yoki davlat organi uchun' },
    noting: 'Ma’lumotnoma tayyorlayapman, taxminan bir daqiqa. Shu yerga yuboraman.',
    noteTitle: (name) => `«${name}» bo‘yicha ma’lumotnoma`,
    noteParts: { points: 'Asosiysi', dates: 'Muddat va summalar', todo: 'Nima qilish kerak', questions: 'Nimani aniqlash kerak' },
    noteSaved: 'Ma’lumotnoma ishda hujjat yonida turibdi. Agar ish materiallarini yuristga ochgan bo‘lsangiz, u ham uni o‘sha yerda ko‘radi.',
    noteLoose: 'Hujjat ishda emas, shuning uchun ma’lumotnoma hozircha faqat shu yerda. Saytda ishni oching va «Mavjudini bog‘lash»ni bosing — ma’lumotnoma hujjat bilan birga ishda paydo bo‘ladi.',
    notingFor: (purpose, name) => `«${name}» bo‘yicha ma’lumotnoma tayyorlayapman: ${purpose.toLowerCase()}. Taxminan bir daqiqa, shu yerga yuboraman.`,
    openNote: 'Ishdagi ma’lumotnomani ochish',
    setDeadline: 'Muddat qo‘yish',
    whichDate: (title) => `«${title}» ishiga qaysi sanani muddat qilib qo‘yay?\n\nUch kun va bir kun oldin eslataman — shu yerda va saytda. Agar ish materiallarini yuristga ochgan bo‘lsangiz, eslatma unga ham boradi.`,
    deadlineSet: (text, date, title) => `«${title}» ishidagi muddat: ${text}. ${date} dan uch kun va bir kun oldin eslataman.`,
    deadlineThere: (text, date, title) => `Bu muddat «${title}» ishida allaqachon bor: ${text}.`,
    noDates: 'Ma’lumotnomada muddat qilib qo‘yiladigan sana yo‘q. Muddatni saytdagi ishda qo‘shish mumkin.',
    openCase: 'Ishni ochish',
    analyzing: 'Tahlil qilyapman, taxminan bir daqiqa. Shu yerga yuboraman.',
    result: (name, r) => `«${name}»${r.documentType ? `: ${r.documentType}` : ''}. Xavf: ${r.risk || '—'}, baho ${r.score ?? '—'} / 100.`,
    more: (n) => `yana ${n} ta — ilovada`,
    limit: 'Bugungi bepul tahlillar tugadi. Ertaga yana bo‘ladi, obuna bilan esa cheklovsiz.',
    stale: 'Tugma eskirgan. Faylni qayta yuboring.',
    placeGone: 'Bu ish yopilgan yoki mavjud emas. Faylni qayta yuboring.',
    full: 'Hujjatlar uchun joy tugadi. Ilovada keraksizlarini o‘chiring.',
    failed: 'Bo‘lmadi. Qayta urinib ko‘ring yoki faylni ilovada yuklang.',
    app: 'Ilova quyidagi tugma orqali ochiladi.',
    settings: 'Sozlamalarda nima haqida yozishimni tanlashingiz yoki Telegramni uzib qo‘yishingiz mumkin.',
    help: '/app — ilovani ochish\n/settings — bildirishnomalarni tanlash\n\nBu yerga fayl yoki rasm yuboring — kerakli ishga qo‘yaman.\n\nBotni akkauntingizga ulash uchun saytda «Sozlamalar»ni oching va Telegram yonidagi «Ulash» tugmasini bosing.',
    linked: (who) => `Akkaunt ulandi: ${who}. Bildirishnomalar shu yerga keladi.`,
    expired: 'Havola endi ishlamaydi. Saytda «Sozlamalar»ni ochib, «Ulash» tugmasini yana bosing.',
    open: 'eMaslaXatni ochish', lawyer: 'Men yuristman', toSettings: 'Sozlamalarni ochish',
    commands: { start: 'Boshlash', app: 'Ilovani ochish', settings: 'Bildirishnomalarni sozlash', help: 'Bot nima qila oladi' },
  },
};
// По задаче бот говорит по-русски или по-узбекски: узбекский Telegram — по-узбекски, любой другой — по-русски
const textFor = (code) => (String(code || '').startsWith('uz') ? TEXT.uz : TEXT.ru);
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
  const query = update?.callback_query;
  if (query) {
    if (query.message?.chat?.type !== 'private') return { method: 'answerCallbackQuery', callback_query_id: query.id };
    return files.onButton(query, { t: textFor(query.from.language_code), call, opens });
  }
  const message = update?.message;
  if (message?.chat?.type !== 'private' || !message.from?.id) return null;
  const t = textFor(message.from.language_code);
  const telegramId = String(message.from.id);
  const [, command, arg] = /^\/([a-z]+)(?:@\w+)?(?:\s+(\S+))?/.exec(message.text || '') || [];
  const answer = (text, ...buttons) => ({ method: 'sendMessage', chat_id: message.chat.id, text, reply_markup: { inline_keyboard: buttons.map((b) => [b]) } });
  if (files.fileOf(message)) return files.offer(message, { t, answer, opens });

  if (command === 'start') {
    // Человек снова открыл бота — писать ему опять можно
    await User.update({ telegramBlockedAt: null }, { where: { telegramId, telegramBlockedAt: { [Op.ne]: null } } });
    if (arg?.startsWith('link_')) return answer(await acceptLink(arg.slice(5), telegramId, t), opens(t.open, '/tg'));
    return answer(t.hello(String(message.from.first_name || '').slice(0, 60)), opens(t.open, '/tg'), opens(t.lawyer, '/tg?role=lawyer'));
  }
  if (command === 'settings') return answer(t.settings, opens(t.toSettings, '/tg?open=settings'));
  if (command === 'app' || command === 'help') return answer(t[command], opens(t.open, '/tg'));
  const named = await files.named(message, { t, call, opens });
  if (named !== undefined) return named;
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
  await call('setWebhook', { url: `${host.replace(/\/$/, '')}/api/telegram/webhook`, secret_token: webhookSecret(), allowed_updates: ['message', 'callback_query'] });
  await call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'eMaslaXat', web_app: { url: `${site()}/tg` } } });
  const commands = (lang) => Object.entries(TEXT[lang].commands).map(([command, description]) => ({ command, description }));
  await call('setMyCommands', { commands: commands('ru') });
  await call('setMyCommands', { commands: commands('uz'), language_code: 'uz' });
  logger.info('[Telegram] bot ready');
}

module.exports = { webhookSecret, reply, enqueue, drain, deliver, start, enabled, bind, createLink, switchFor };
