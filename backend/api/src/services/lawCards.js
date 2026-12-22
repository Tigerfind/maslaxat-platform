const { AIMessage, AIConversation, sequelize } = require('../models');
const lawBase = require('./lawBase');
const logger = require('../config/logger');
const { citesIn } = require('./carrySources');

/**
 * Карточки норм под ответом. elex отдаёт и те статьи, на которые ответ не опирается (сверяет только номер),
 * и не всегда на языке ответа. Оставляем названные в ответе; шапка — коротко на языке ответа;
 * русский официальный текст — из нашей базы законов (оригинал), пояснение пишется по просьбе при раскрытии карточки.
 */

// «ст. 51 Об инвестициях…», «ст. 14 Закон РУз «Об акционерных обществах…»», «ст. 554 ГК РУз», «п.83 Об утверждении правил» → { kind, num, code | law }
const parseRef = (ref) => {
  const m = String(ref || '').match(/^(ст\.|статья|п\.)\s*(\d+(?:[.-]\d+)*)\s+(.+)$/i);
  if (!m) return null;
  const rest = m[3].replace(/^Закона?\s+(?:РУз|Республики\s+Узбекистан)?\s*/i, '').replace(/[«»"“”]/g, '').replace(/\s*РУз\.?$/i, '').trim();
  const code = lawBase.normalizeCode(rest);
  return { kind: /^п/i.test(m[1]) ? 'п' : 'ст', num: m[2], ...(code ? { code } : { law: rest }) };
};

// ─── Какие нормы назвал ответ ───────────────────────────────

// Каким языком написано название от elex: «Article 51 of the Law on…», «51-modda. …», иначе русское
const MARKS = { en: /\b(?:articles?|clause|paragraph|point)\b/i, uz: /модда|банд/i, uzl: /modda|band/i };
const actLang = (act) => Object.keys(MARKS).find((l) => MARKS[l].test(act)) || 'ru';

// Название закона рядом со ссылкой и его язык. «To‘g‘risida» пишут с любым апострофом
const UZL_ON = 'to.?g.?risida';
const NAMED = [
  ['ru', /закон\p{L}*[^«"“.;]{0,60}[«"“]([^»"”]{4,200})/iu], ['ru', /закон\p{L}*\s+(?:руз\s+|республики узбекистан\s+)?(об?\s+[^.;,()«»]{3,120})/iu],
  ['en', /\blaws?\s+(?:of the republic of uzbekistan\s+)?[“"«‘]?(on\s+[^.;()”"»]{3,120})/i],
  ['uz', /[«"“]([^»"”]{4,200})[»"”]\s*(?:ги)?\s*(?:қонун|қарор)/iu], ['uz', /([\p{L}\s,]{4,120}?)\s*тўғрисида/iu],
  ['uzl', /[«"“]([^»"”]{4,200})[»"”]\s*(?:gi)?\s*(?:qonun|qaror)/iu], ['uzl', new RegExp(`([\\p{L}\\s,‘’'ʻ\`]{4,120}?)\\s*${UZL_ON}`, 'iu')],
];
const lawNamed = ({ after, before }) => {
  // закон стоит сразу после номера; дальше в той же фразе может идти уже другой
  const own = after.match(/^[\s,(—–-]*(об?\s+[а-яё][^.;,()«»]{3,120})/iu);
  if (own) return { lang: 'ru', name: own[1] };
  for (const [side, near] of [[after, (m) => m.index <= 25], [before, (m) => before.length - m.index - m[0].length <= 40]]) {
    for (const [lang, rx] of NAMED) { const m = side.match(rx); if (m && near(m)) return { lang, name: m[1] }; }
  }
  return null;
};
const COMMON = /^(?:закон|респу|узбек|ўзбек|o.?zbe|uzbek|repub|руз|the|and|for|law|laws|artic|modda|модда|qonun|қонун|to.?g|тўғри|haqid|ҳақид|ва|va|его|при|для)/;
const SHORT = { ооо: 'обществах ограниченной ответственностью', ао: 'акционерных обществах', мкд: 'многоквартирными домами' };
const stems = (text) => new Set((String(text || '').toLowerCase().replace(/ё/g, 'е').replace(/[‘’'ʻ`]/g, '').match(/\p{L}+/gu) || [])
  .flatMap((w) => (SHORT[w] || w).split(' ')).filter((w) => w.length >= 3 && !COMMON.test(w)).map((w) => w.slice(0, 5)));
const actOf = (s) => String(s.title || '').split(/\s+[—–]\s+/)[0];

/** Ссылка ответа говорит об этой норме: да, нет или неясно (закон рядом не назван, назван на другом языке). */
const speaksOf = (cite, p, s) => {
  if (cite.code && cite.code !== 'закон') return cite.code === p.code;
  const said = lawNamed(cite);
  if (p.code) return said || cite.code ? false : null;
  if (!said) return null;
  const known = said.lang === 'ru' ? stems(p.law) : actLang(actOf(s)) === said.lang ? stems(actOf(s)) : new Set();
  const words = stems(said.name);
  if (!known.size || !words.size) return null;
  const common = [...words].filter((w) => known.has(w)).length;
  return common >= 2 || common * 2 >= Math.min(words.size, known.size);
};

/** Только нормы, на которые опирается ответ. Ответ без единой ссылки не судим — список как есть. */
const cited = (reply, sources = []) => {
  const cites = citesIn(reply);
  if (!cites.length) return sources;
  return sources.filter((s) => {
    const p = parseRef(s.ref);
    if (!p) return true;
    const said = cites.filter((c) => c.kind === p.kind && c.number === p.num).map((c) => speaksOf(c, p, s));
    // «Article 14» рядом с «ст. 14 Закона «О собственности»»: ясная ссылка главнее неясной
    return said.includes(true) || (said.length > 0 && !said.includes(false));
  });
};

// ─── Шапка на языке ответа ──────────────────────────────────

// «Article 5 of the Law of the Republic of Uzbekistan “On LLCs” — Corporate Name» → «Article 5 of the Law “On LLCs”»
const STATE = /\s*(?:of the Republic of Uzbekistan|Republic of Uzbekistan|Республики Узбекистан|РУз|O[‘’'ʻ`]?zbekiston Respublikasining|Ўзбекистон Республикасининг)(?=[\s,“"«]|$)/giu;
// Кодексы на языке ответа: шапка не зависит от того, перевёл ли elex название (у перенесённых из прошлых ответов оно на старом языке)
const CODES = {
  ГК: ['Civil Code', 'Фуқаролик кодекси', 'Fuqarolik kodeksi'], ТК: ['Labour Code', 'Меҳнат кодекси', 'Mehnat kodeksi'],
  ГПК: ['Civil Procedure Code', 'Фуқаролик процессуал кодекси', 'Fuqarolik protsessual kodeksi'],
  ЭПК: ['Economic Procedure Code', 'Иқтисодий процессуал кодекси', 'Iqtisodiy protsessual kodeksi'],
  УПК: ['Criminal Procedure Code', 'Жиноят-процессуал кодекси', 'Jinoyat-protsessual kodeksi'], УК: ['Criminal Code', 'Жиноят кодекси', 'Jinoyat kodeksi'],
  УИК: ['Penal Enforcement Code', 'Жиноят-ижроия кодекси', 'Jinoyat-ijroiya kodeksi'],
  НК: ['Tax Code', 'Солиқ кодекси', 'Soliq kodeksi'], СК: ['Family Code', 'Оила кодекси', 'Oila kodeksi'], ЖК: ['Housing Code', 'Уй-жой кодекси', 'Uy-joy kodeksi'],
  ЗК: ['Land Code', 'Ер кодекси', 'Yer kodeksi'], КоАО: ['Code of Administrative Liability', 'Маъмурий жавобгарлик тўғрисидаги кодекс', 'Ma’muriy javobgarlik to‘g‘risidagi kodeks'],
  КАС: ['Code of Administrative Court Procedure', 'Маъмурий суд ишларини юритиш тўғрисидаги кодекс', 'Ma’muriy sud ishlarini yuritish to‘g‘risidagi kodeks'],
  ГрК: ['Urban Planning Code', 'Шаҳарсозлик кодекси', 'Shaharsozlik kodeksi'], ТамК: ['Customs Code', 'Божхона кодекси', 'Bojxona kodeksi'],
  БК: ['Budget Code', 'Бюджет кодекси', 'Budjet kodeksi'], Конституция: ['Constitution', 'Конституция', 'Konstitutsiya'],
};
const AT = { en: 0, uz: 1, uzl: 2 };
const NUMBERED = {
  ст: { ru: (n) => `ст. ${n}`, en: (n) => `Article ${n}`, uz: (n) => `${n}-модда`, uzl: (n) => `${n}-modda` },
  п: { ru: (n) => `п. ${n}`, en: (n) => `Clause ${n}`, uz: (n) => `${n}-банд`, uzl: (n) => `${n}-band` },
};

/** name — название закона на языке ответа, если elex прислал его не на нём (см. dress). */
const headOf = (s, p, lang, name) => {
  const [act, ...rest] = String(s.title || '').split(/\s+[—–]\s+/);
  const own = actLang(act) === lang;
  const heading = own && rest.length ? rest.join(' — ') : undefined; // название статьи — только на языке ответа
  if (!p) return { head: own && act ? act : s.ref, heading };
  const at = NUMBERED[p.kind][lang](p.num);
  if (p.code) return { head: `${lang in AT && CODES[p.code] ? CODES[p.code][AT[lang]] : p.code === 'Конституция' ? 'Конституция' : `${p.code} РУз`}, ${at}`, heading };
  // «51-модда Инвестициялар … тўғрисида» — в том же виде, что и остальные шапки: название, затем статья
  const uzbek = own && act.match(/^\d[\d.-]*-(?:модда|modda|банд|band)\S*\s+(.{4,})$/iu);
  if (uzbek) return { head: `«${uzbek[1].replace(STATE, '').replace(/[«»"“”]/g, '').trim()}», ${at}`, heading };
  // «Paragraph 23. On the Practice…», «Article 5 of the Law “On…”» — так же: название, затем статья
  const english = own && lang === 'en' && act.match(/^(?:article|clause|paragraph)\s+\d[\d.-]*\s+(?:of\s+)?(?:the\s+)?(?:law\b\s*)?(.{4,})$/iu);
  if (english) return { head: `“${english[1].replace(STATE, '').replace(/[«»"“”]/g, '').trim()}”, ${at}`, heading };
  if (own && lang !== 'ru') return { head: act.replace(STATE, '').replace(/\s{2,}/g, ' ').trim(), heading };
  const quoted = lang === 'en' ? `“${name || p.law}”` : `«${name || p.law}»`;
  return { head: `${lang === 'ru' && p.kind === 'ст' && /^об?\s/i.test(p.law) ? 'Закон ' : ''}${quoted}, ${at}`, heading };
};

const within = (ms, work) => {
  let timer;
  return Promise.race([work, new Promise((r) => { timer = setTimeout(() => r(null), ms); })]).finally(() => clearTimeout(timer));
};

// Названия законов на другом языке: их немного, поэтому переводим один раз
const names = new Map();
const lawName = async (law, lang) => {
  const key = `${lang}|${law}`;
  if (names.has(key)) return names.get(key);
  const text = await within(8000, require('./legalAi').translate(`«${law}»`, { uz: 'uzc', uzl: 'uz', en: 'en' }[lang])).catch(() => null);
  const name = String(text || '').split('\n')[0].replace(/[«»"“”*]/g, '').trim().slice(0, 300);
  if (names.size > 1000) names.clear();
  if (name) names.set(key, name);
  return name || null;
};

const articleOf = async (p) => {
  const found = p && await within(5000, lawBase.getArticle({ ...p, kind: p.kind === 'п' ? 'point' : 'article' })).catch((err) => { logger.warn('Law original not found', { message: err.message }); return null; });
  return found?.text && /^п/.test(found.ref) === (p.kind === 'п') ? found : null; // пункт 14 — не статья 14
};

/** Шапка на языке ответа и русский оригинал. Базы нет или статья не нашлась — остаётся текст elex с пометкой «перевод». */
const dress = (sources = [], lang = 'ru') => Promise.all(sources.map(async (s) => {
  const p = parseRef(s.ref);
  const foreign = p?.law && lang !== 'ru' && actLang(actOf(s)) !== lang;
  const [original, name] = await Promise.all([articleOf(p), foreign ? lawName(p.law, lang) : null]);
  return {
    ...s,
    ...headOf(s, p, lang, name),
    ...(original ? { text: original.text, original: { ref: original.ref, title: original.title, edition: original.edition }, url: s.url || original.url } : { unofficial: Boolean(s.translated) }),
  };
}));

/**
 * Статьи кодексов, на которые ответ опирается, а elex карточкой не прислал (его сверка не знает, например, «Labor Code»).
 * Берём из нашей базы законов; кодекс и номер в ответе названы прямо, угадывать нечего.
 */
const named = async (reply, sources = []) => {
  const has = new Set(sources.map((s) => parseRef(s.ref)).filter((p) => p?.code && p.kind === 'ст').map((p) => `${p.code}|${p.num}`));
  const missing = [...new Map(citesIn(reply).filter((c) => c.kind === 'ст' && lawBase.CODE_NAMES[c.code] && !has.has(`${c.code}|${c.number}`))
    .map((c) => [`${c.code}|${c.number}`, { kind: 'ст', code: c.code, num: c.number }])).values()].slice(0, 8);
  const found = (await Promise.all(missing.map(articleOf))).filter(Boolean);
  return [...sources, ...found.map((n) => ({ ref: n.ref, title: `${n.ref} — ${n.title}`, text: n.text, url: n.url, active: n.active }))];
};

// ─── Пояснение ──────────────────────────────────────────────

// Пояснение нормы простыми словами: один раз на статью и язык (законы меняются раз в ночь)
const LANGS = { ru: 'русском', uz: 'узбекском (кириллица)', uzl: 'узбекском (латиница)', en: 'английском' };
const DAY = 24 * 3600 * 1000;
const explained = new Map();

/** Поясняем только норму, которая стоит под ответом этого человека: чужой текст к ИИ через карточку не попадёт. */
const explain = async ({ userId, ref, lang }) => {
  const own = await AIMessage.findOne({
    where: sequelize.literal('"AIMessage"."sources" @> :hit::jsonb'),
    include: [{ model: AIConversation, attributes: [], where: { userId }, required: true }],
    replacements: { hit: JSON.stringify([{ ref }]) },
    order: [['createdAt', 'DESC']],
  });
  if (!own) return null;
  const key = `${ref}|${lang}`;
  const hit = explained.get(key);
  if (hit && Date.now() - hit.at < DAY) return hit.text;
  const law = (await articleOf(parseRef(ref)))?.text || own.sources.find((s) => s.ref === ref)?.text;
  if (!String(law || '').trim()) return null;
  const text = (await require('./legalAi').plainChat({
    system: `Объясни норму закона Узбекистана простыми словами на ${LANGS[lang]} языке: 2–4 коротких предложения, что она значит для обычного человека. `
      + 'Опирайся только на текст нормы, ничего не добавляй от себя, без ссылок на другие статьи и без советов. Только пояснение, без вступления и разметки.',
    messages: [{ role: 'user', content: `${ref}\n\n${String(law).slice(0, 6000)}` }],
    maxTokens: 500,
  })).replace(/\*\*/g, '').trim();
  if (explained.size > 2000) explained.clear();
  if (text) explained.set(key, { text, at: Date.now() });
  return text || null;
};

module.exports = { cited, named, dress, explain, headOf, parseRef };
