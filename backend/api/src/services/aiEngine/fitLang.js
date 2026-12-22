const { textLang } = require('../chatLang');
const logger = require('../../config/logger');

// Коды языка хода (экран) → коды legalAi.translate
const TO = { ru: 'ru', uz: 'uzc', uzl: 'uz', en: 'en' };

/**
 * Ответ ИИ на другом языке, чем писал человек (elex решает язык сам и ошибается: «What u mean ?» он считает русским):
 * переводим текст и вопросы-карточки. Ячейки, собранные из прежнего текста, убираем — экран покажет переведённый текст.
 * Перевод не удался — отдаём ответ как есть: лучше чужой язык, чем ошибка.
 */
// Короткий ответ («Понял.») словами не распознать — хватает алфавита: кириллица в английском или узбекском латиницей ходе чужая
const cyrShare = (text) => {
  const letters = String(text || '').match(/\p{L}/gu) || [];
  return { n: letters.length, cyr: letters.filter((c) => /[а-яёўқғҳ]/i.test(c)).length / (letters.length || 1) };
};
// перевод оставил чужой алфавит (половина фраз не переведена) — ещё одна попытка
const halfDone = (text, lang) => (['en', 'uzl'].includes(lang) ? cyrShare(text).cyr > 0.25 : cyrShare(text).cyr < 0.5);
const scriptLang = (text, lang) => {
  const { n, cyr } = cyrShare(text);
  const letters = { length: n };
  if (letters.length < 2) return null;
  if (['en', 'uzl'].includes(lang) && cyr > 0.6) return 'ru';
  if (['ru', 'uz'].includes(lang) && cyr < 0.2) return 'en';
  return null;
};

const fitLang = async (out, lang, translate = require('../legalAi').translate) => {
  const said = textLang(out.reply) || scriptLang(out.reply, lang);
  if (!TO[lang] || !said || said === lang) return out;
  try {
    let reply = await translate(out.reply, TO[lang]);
    if (halfDone(reply, lang)) reply = await translate(reply, TO[lang]);
    const { clarify } = out.blocks || {};
    let asked;
    if (clarify) {
      // Пачка строк переводится разом; модель слила или потеряла строку — эта пачка по одной строке; не вышло и так — строка как была.
      // Карточку не выбрасываем: вопрос на чужом языке лучше, чем пропавший вопрос
      const one = (x) => (x ? translate(x, TO[lang]).then((t) => String(t).trim() || x, () => x) : x);
      const pack = async (xs) => {
        const live = xs.filter(Boolean);
        const done = live.length ? String(await translate(live.join('\n'), TO[lang]).catch(() => '')).split('\n').map((x) => x.trim()).filter(Boolean) : [];
        const got = done.length === live.length ? done : await Promise.all(live.map(one));
        let k = 0;
        return xs.map((x) => (x ? got[k++] : x));
      };
      const qs = clarify.questions || [];
      const [head, ...rest] = await Promise.all([
        pack([clarify.question, ...clarify.options, clarify.skip]),
        ...qs.map((q) => pack([q.question, ...q.options, ...(q.hints || []), q.why])),
      ]);
      asked = { ...clarify, question: head[0], options: head.slice(1, 1 + clarify.options.length) };
      if (clarify.skip) asked.skip = head[1 + clarify.options.length];
      if (qs.length) {
        asked.questions = qs.map((q, n) => {
          const t = rest[n];
          const o = q.options.length;
          const done = { ...q, question: t[0], options: t.slice(1, 1 + o) };
          if (q.hints) done.hints = t.slice(1 + o, 1 + o + q.hints.length).map((h) => h || '');
          if (q.why) done.why = t[t.length - 1]; else delete done.why;
          if (q.recommended) done.recommended = done.options[q.options.indexOf(q.recommended)];
          return done;
        });
      }
    }
    const keep = out.blocks ? { document: out.blocks.document, ...(asked && { clarify: asked }) } : null;
    Object.keys(keep || {}).forEach((k) => keep[k] === undefined && delete keep[k]);
    return { ...out, reply, blocks: keep && Object.keys(keep).length ? keep : null };
  } catch (err) {
    logger.warn('Answer language not fitted', { lang, said, message: err.message });
    return out;
  }
};

module.exports = { fitLang };
