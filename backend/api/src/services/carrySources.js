/**
 * Перевод или пересказ прошлого ответа («на анг») ИИ присылает без статей: закон он заново не ищет.
 * Берём статьи из прошлых ответов той же беседы — только те, что названы в этом тексте, и только из того же кодекса.
 */
const CODES = [ // порядок важен: процессуальные кодексы раньше обычных
  ['ГПК', /ГПК|civil procedur|fuqarolik protsess|фуқаролик процесс/i], ['ЭПК', /ЭПК|economic procedur|iqtisodiy protsess|иқтисодий процесс/i],
  ['УПК', /УПК|criminal procedur|jinoyat[- ]protsess|жиноят[- ]процесс/i], ['ГК', /(?<!\p{L})ГК|civil code|fuqarolik kodeks|фуқаролик кодекс/iu],
  ['ТК', /(?<!\p{L})ТК|labou?r code|mehnat kodeks|меҳнат кодекс/iu], ['СК', /(?<!\p{L})(?:СК|ОК)(?!\p{L})|family code|oila kodeks|оила кодекс/iu],
  ['ЖК', /(?<!\p{L})ЖК|housing code|uy[- ]joy kodeks|уй[- ]жой кодекс/iu], ['НК', /(?<!\p{L})НК|tax code|soliq kodeks|солиқ кодекс/iu],
  ['КоАО', /КоАО|administrative (?:liability|responsibility)|ma.?muriy javobgarlik|маъмурий жавобгарлик/i], ['УК', /(?<!\p{L})УК|criminal code|jinoyat kodeks|жиноят кодекс/iu],
  ['ЗК', /(?<!\p{L})ЗК|land code|yer kodeks|ер кодекс/iu], ['закон', /закон|(?<!\p{L})law\b|qonun|қонун/iu],
];
const codeOf = (text) => (CODES.find(([, mark]) => mark.test(text)) || [null])[0];
const CITE = /(?<![\p{L}\d-])(?:(?:ст\.|стать\p{L}+|articles?|art\.)\s*(\d+(?:-\d+)?)|(\d+(?:-\d+)?)\s?-?\s?(?:модда|modda)\p{L}*)/giu;

/** Статьи, на которые ссылается текст: [{ number, code }]; code — null, если кодекс рядом не назван. */
const citesIn = (text) => {
  const found = [...String(text || '').matchAll(CITE)];
  return found.map((m, i) => {
    const end = m.index + m[0].length;
    // по-узбекски кодекс стоит перед номером статьи, по-русски и по-английски — после него
    const near = m[2]
      ? text.slice(Math.max(m.index - 70, i ? found[i - 1].index + found[i - 1][0].length : 0), m.index).split(/[.;)]/).pop()
      : text.slice(end, Math.min(end + 70, found[i + 1]?.index ?? text.length)).split(/[;).]/)[0];
    return { number: m[1] || m[2], code: codeOf(near) };
  });
};

/** previous — статьи прошлых ответов, от нового к старому. Не уверены, какая статья имелась в виду, — не ставим никакой. */
const carrySources = (text, sources, previous) => {
  if (sources?.length || !previous.length) return sources || [];
  const known = previous.filter((s, i) => s.text && !s.missing && previous.findIndex((x) => x.ref === s.ref) === i)
    .map((s) => ({ s, ...citesIn(s.ref)[0] }));
  const picked = citesIn(text).map(({ number, code }) => {
    const same = known.filter((k) => k.number === number && (!code || k.code === code));
    return same.length === 1 ? same[0].s : null;
  }).filter(Boolean);
  return [...new Set(picked)];
};

/** Беседа по порядку: каждому ответу без статей возвращаем статьи из ответов выше. */
const withCarried = (messages) => {
  let previous = [];
  return messages.map((m) => {
    if (m.isUser) return m;
    const sources = carrySources(m.text, m.sources, previous);
    previous = [...sources, ...previous];
    return { ...m, sources };
  });
};

module.exports = { carrySources, withCarried };
