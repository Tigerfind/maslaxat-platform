const { textLang } = require('./chatLang');
const logger = require('../config/logger');

/**
 * Доска на языке интерфейса. Звенья elex пишет на языке дела; для другого языка переводим их один раз и храним словарём
 * «строка → перевод» в analysis.words, поэтому дополненное дело переводит только новое. Имена и цитаты остаются как в документах.
 */
const TO = { ru: 'ru', uz: 'uzc', uzl: 'uz', en: 'en' }; // коды экрана → коды legalAi.translate
const PACK = 30;
const busy = new Set();

const stringsOf = (a = {}) => [...new Set([
  ...(a.chain || []).flatMap((e) => [e.title, e.text, e.duty?.due, e.duty?.who, e.duty?.to, e.amount, ...(e.from || []).map((f) => f.why)]),
  ...(a.parties || []).flatMap((p) => [p.role, ...(p.ties || []).map((x) => x.label)]),
].filter((s) => typeof s === 'string' && /\p{L}/u.test(s)))];

const isOther = (a, lang) => {
  const text = (a?.chain || []).map((e) => `${e.title}. ${e.text || ''}`).join(' ').slice(0, 4000);
  const said = textLang(text) || (/[ўқғҳ]/i.test(text) ? 'uz' : /[а-яё]/i.test(text) ? 'ru' : null); // слов мало — хватает алфавита
  return Boolean(said && said !== lang);
};

/** Словарь дела на языке lang: { words, done }. done: false — перевод идёт или часть строк не перевелась. */
const wordsFor = async (item, lang) => {
  const a = item.analysis || {};
  if (!TO[lang] || !a.chain?.length || !isOther(a, lang)) return { words: {}, done: true };
  const have = a.words?.[lang] || {};
  const names = new Set((a.parties || []).map((p) => p.name)); // «кто должен» часто назван именем: его не переводим
  const need = stringsOf(a).filter((s) => !(s in have) && !names.has(s));
  const key = `${item.id}:${lang}`;
  if (!need.length || busy.has(key)) return { words: have, done: !need.length };
  busy.add(key);
  try {
    const packs = Array.from({ length: Math.ceil(need.length / PACK) }, (_, i) => need.slice(i * PACK, (i + 1) * PACK));
    const found = {};
    for (const pack of packs) {
      const said = await require('./legalAi').translate(pack.map((s, i) => `${i + 1}| ${s.replace(/\s*\n\s*/g, ' ')}`).join('\n'), TO[lang]);
      // Строку узнаём по номеру: потерянная останется как в деле и переведётся в следующий раз
      for (const [, n, line] of String(said).matchAll(/^\s*(\d+)\s*\|\s*(.+?)\s*$/gm)) if (pack[n - 1]) found[pack[n - 1]] = line;
    }
    const words = { ...have, ...found };
    const { fn, col, cast, literal } = require('sequelize');
    const deep = fn('jsonb_set', fn('jsonb_set', col('analysis'), literal("'{words}'"), fn('coalesce', literal("analysis->'words'"), literal("'{}'::jsonb"))), literal(`'{words,${lang}}'`), cast(JSON.stringify(words), 'jsonb'));
    await item.constructor.update({ analysis: deep }, { where: { id: item.id }, silent: true });
    return { words, done: need.every((s) => s in found) };
  } catch (err) {
    logger.warn('Case board not translated', { lang, message: err.message });
    return { words: have, done: true }; // повторять сами не будем: экран покажет слова дела
  } finally {
    busy.delete(key);
  }
};

/** Разбор с подставленными переводами — для PDF. */
const inWords = (a, lang) => {
  const words = a?.words?.[lang];
  if (!words) return a;
  const w = (s) => words[s] || s;
  return {
    ...a,
    chain: (a.chain || []).map((e) => ({ ...e, title: w(e.title), text: w(e.text), ...(e.amount && { amount: w(e.amount) }), ...(e.duty && { duty: { ...e.duty, who: w(e.duty.who), to: w(e.duty.to), due: w(e.duty.due) } }), from: (e.from || []).map((f) => ({ ...f, why: w(f.why) })) })),
    parties: (a.parties || []).map((p) => ({ ...p, role: w(p.role), ties: (p.ties || []).map((x) => ({ ...x, label: w(x.label) })) })),
  };
};

module.exports = { inWords, wordsFor };
