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
const scriptLang = (text, lang) => {
  const letters = String(text || '').match(/\p{L}/gu) || [];
  const cyr = letters.filter((c) => /[а-яёўқғҳ]/i.test(c)).length / (letters.length || 1);
  if (letters.length < 2) return null;
  if (['en', 'uzl'].includes(lang) && cyr > 0.6) return 'ru';
  if (['ru', 'uz'].includes(lang) && cyr < 0.2) return 'en';
  return null;
};

const fitLang = async (out, lang, translate = require('../legalAi').translate) => {
  const said = textLang(out.reply) || scriptLang(out.reply, lang);
  if (!TO[lang] || !said || said === lang) return out;
  try {
    const reply = await translate(out.reply, TO[lang]);
    const { clarify } = out.blocks || {};
    let asked;
    if (clarify) {
      const qs = clarify.questions || [];
      const lines = [clarify.question, ...clarify.options, ...qs.flatMap((q) => [q.question, ...q.options, ...(q.hints || []).map((h) => h || '—'), q.why || '—']), clarify.skip || '—'];
      const done = String(await translate(lines.join('\n'), TO[lang]).catch(() => '')).split('\n').map((x) => x.trim()).filter(Boolean);
      if (done.length === lines.length) {
        let i = 0;
        const next = () => done[i++];
        const dash = (x) => (x === '—' ? undefined : x);
        asked = { ...clarify, question: next(), options: clarify.options.map(next) };
        if (qs.length) {
          asked.questions = qs.map((q) => {
            const t = { ...q, question: next(), options: q.options.map(next) };
            if (q.hints) t.hints = q.hints.map(() => (dash(next()) || ''));
            const why = dash(next());
            if (q.recommended) t.recommended = t.options[q.options.indexOf(q.recommended)];
            if (why && q.why) t.why = why; else delete t.why;
            return t;
          });
        }
        const skip = dash(next());
        if (skip && clarify.skip) asked.skip = skip;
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
