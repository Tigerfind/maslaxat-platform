const rows = require('./messages');
const { toLatin } = require('../utils/uzLatin');
const logger = require('../config/logger');

/**
 * Сервер пишет ответы по-русски, а человек видит их на языке интерфейса: переводим один раз, на выходе.
 * Язык называет клиент в X-UI-Lang (ru, uz — кириллица, uzl — латиница, en); без заголовка всё как раньше.
 */
const LANGS = ['ru', 'uz', 'uzl', 'en'];
const exact = new Map(rows.map((r) => [r[0], r]));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const patterns = rows.filter((r) => /\{\d\}/.test(r[0])).map((r) => ({
  row: r,
  slots: [...r[0].matchAll(/\{(\d)\}/g)].map((m) => m[1]),
  test: new RegExp(`^${escape(r[0]).replace(/\\\{\d\\\}/g, '([\\s\\S]+?)')}$`),
})).sort((a, b) => b.row[0].length - a.row[0].length); // сначала самые подробные: «{1}: до {2}» подходит слишком многому

const inLang = (row, lang) => (lang === 'en' ? row[2] : lang === 'uz' ? row[1] : lang === 'uzl' ? toLatin(row[1]) : row[0]);

/**
 * Русский текст → на языке lang; незнакомый — null. Подставленные имена и файлы не трогаем.
 * loose — и шаблоны, которые начинаются с подстановки («{1}: до {2}»): годятся уведомлениям, а в ответе ИИ нашли бы лишнее.
 */
const translate = (text, lang, { loose = false } = {}) => {
  if (exact.has(text)) return inLang(exact.get(text), lang);
  for (const { row, slots, test } of patterns) {
    const found = (loose || !row[0].startsWith('{')) && text.match(test);
    if (found) {
      const values = Object.fromEntries(slots.map((slot, i) => [slot, exact.has(found[i + 1]) ? inLang(exact.get(found[i + 1]), lang) : found[i + 1]]));
      return inLang(row, lang).replace(/\{(\d)\}/g, (_, slot) => values[slot]);
    }
  }
  return null;
};

// Текста нет в каталоге: по коду ответа говорим общее, но на понятном языке
const GENERAL = {
  400: ['Проверьте данные и попробуйте ещё раз.', 'Маълумотларни текшириб, яна уриниб кўринг.', 'Check the details and try again.'],
  401: ['Войдите ещё раз.', 'Қайтадан киринг.', 'Sign in again.'],
  403: ['Недостаточно прав.', 'Ҳуқуқингиз етарли эмас.', 'You don’t have permission for this.'],
  404: ['Не найдено.', 'Топилмади.', 'Not found.'],
  409: ['Данные уже изменились. Обновите страницу.', 'Маълумот ўзгарган. Саҳифани янгиланг.', 'This has already changed. Refresh the page.'],
  413: ['Файл слишком большой.', 'Файл жуда катта.', 'The file is too large.'],
  429: ['Слишком много запросов, попробуйте позже.', 'Сўровлар жуда кўп, кейинроқ уриниб кўринг.', 'Too many requests, try again later.'],
  500: ['Что-то пошло не так. Попробуйте позже.', 'Нимадир хато кетди. Кейинроқ уриниб кўринг.', 'Something went wrong. Try again later.'],
};
const general = (status) => GENERAL[status] || (status === 422 ? GENERAL[400] : GENERAL[500]);

/** Чужой ли текст для интерфейса на lang: русский вне русского, английская фраза библиотеки вне английского. Коды вроде NO_TEXT не трогаем. */
const foreign = (text, lang) => {
  if (/[ўқғҳ]/i.test(text)) return lang !== 'uz';
  if (/[а-яё]/i.test(text)) return lang !== 'ru';
  return lang !== 'en' && /[a-z]{2,} [a-z]{2,}/i.test(text);
};

const sayError = (text, lang, status) => {
  const done = translate(text, lang);
  if (done !== null) return done;
  if (!foreign(text, lang)) return text;
  if (lang !== 'ru') logger.warn('Server message has no translation', { text: text.slice(0, 80) });
  return inLang(general(status), lang);
};

/** Тело ответа: error — всегда на языке интерфейса; message — только наши известные фразы (там бывает и ответ ИИ). */
const sayBody = (body, lang, status = 200) => {
  if (!body || typeof body !== 'object' || Array.isArray(body) || !lang) return body;
  const out = typeof body.toJSON === 'function' ? body.toJSON() : { ...body };
  if (typeof out.error === 'string' && out.error) out.error = sayError(out.error, lang, status);
  if (typeof out.message === 'string') out.message = translate(out.message, lang) ?? out.message;
  return out;
};

/** Уведомление хранится по-русски, показывается на языке читателя. */
const sayNote = (note, lang) => {
  const plain = typeof note.toJSON === 'function' ? note.toJSON() : note;
  if (!lang || lang === 'ru') return plain;
  return { ...plain, title: translate(plain.title || '', lang, { loose: true }) ?? plain.title, message: translate(plain.message || '', lang, { loose: true }) ?? plain.message };
};

const uiLang = (req, res, next) => {
  const named = req.get('X-UI-Lang');
  req.uiLang = LANGS.includes(named) ? named : null;
  if (req.uiLang) {
    const json = res.json.bind(res);
    res.json = (body) => json(sayBody(body, req.uiLang, res.statusCode));
  }
  next();
};

module.exports = { LANGS, sayBody, sayNote, translate, uiLang };
