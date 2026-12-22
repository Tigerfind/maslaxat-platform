/**
 * Перевод или пересказ прошлого ответа («на анг») ИИ присылает без статей: закон он заново не ищет.
 * Берём статьи из прошлых ответов той же беседы — только те, что названы в этом тексте, и только из того же кодекса.
 */
// Латиницей elex пишет и узбекские сокращения (FPK), и русские буквами (GPK). SK и JK значат два кодекса сразу — по ним не судим.
const CODES = [ // порядок важен: процессуальные кодексы раньше обычных
  ['ГПК', /ГПК|(?<!\p{L})[FG]PK(?!\p{L})|ФПК|civil procedur|fuqarolik protsess|фуқаролик процесс|гражданск\p{L}+ процесс/iu], ['ЭПК', /ЭПК|(?<!\p{L})[EI]PK(?!\p{L})|ИПК|economic procedur|iqtisodiy protsess|иқтисодий процесс|экономическ\p{L}+ процесс/iu],
  ['УПК', /УПК|ЖПК|(?<!\p{L})[UJ]PK(?!\p{L})|criminal procedur|jinoyat[- ]protsess|жиноят[- ]процесс|уголовно[- ]процесс/iu],
  ['УИК', /(?<!\p{L})УИК(?!\p{L})|penal enforcement code|jinoyat[- ]ijroiya|жиноят[- ]ижроия|уголовно[- ]исполнит/iu],
  ['ГК', /(?<!\p{L})(?:ГК|ФК|FK|GK)(?!\p{L})|civil code|fuqarolik kodeks|фуқаролик кодекс|гражданск\p{L}+ кодекс/iu],
  ['ТК', /(?<!\p{L})(?:ТК|МК|TK|MK)(?!\p{L})|labou?r code|mehnat kodeks|меҳнат кодекс|трудов\p{L}+ кодекс/iu], ['СК', /(?<!\p{L})(?:СК|ОК)(?!\p{L})|family code|oila kodeks|оила кодекс|семейн\p{L}+ кодекс/iu],
  ['ЖК', /(?<!\p{L})ЖК(?!\p{L})|housing code|uy[- ]joy kodeks|уй[- ]жой кодекс|жилищн\p{L}+ кодекс/iu], ['НК', /(?<!\p{L})(?:НК|NK)(?!\p{L})|tax code|soliq kodeks|солиқ кодекс|налогов\p{L}+ кодекс/iu],
  ['КАС', /(?<!\p{L})КАС(?!\p{L})|code (?:of|on) administrative (?:court|judicial|procedur)|административн\p{L}+ судопроизв|ma.?muriy sud|маъмурий суд/iu],
  ['КоАО', /КоАО|МЖтК|MJtK|KoAO|administrative (?:liability|responsibility)|ma.?muriy javobgarlik|маъмурий жавобгарлик|административн\p{L}+ ответствен/iu],
  ['УК', /(?<!\p{L})УК(?!\p{L})|criminal code|jinoyat kodeks|жиноят кодекс|уголовн\p{L}+ кодекс/iu], ['ЗК', /(?<!\p{L})(?:ЗК|ZK)(?!\p{L})|land code|yer kodeks|ер кодекс|земельн\p{L}+ кодекс/iu],
  ['ГрК', /(?<!\p{L})ГрК(?!\p{L})|(?:urban|town) planning code|shaharsozlik kodeks|шаҳарсозлик кодекс|градостроительн\p{L}+ кодекс/iu], ['ТамК', /(?<!\p{L})(?:ТамК|БожК)(?!\p{L})|customs code|bojxona kodeks|божхона кодекс|таможенн\p{L}+ кодекс/iu],
  ['БК', /(?<!\p{L})БК(?!\p{L})|budget code|byudjet kodeks|бюджет\p{L}* кодекс/iu], ['Конституция', /конституци|constitution|konstitutsiya/i],
  ['закон', /закон|(?<!\p{L})law\b|qonun|қонун/iu],
];
// «МКнинг», «GPKda» — падеж по-узбекски к сокращению не относится
const CASE = /(?<!\p{L})(\p{Lu}[\p{Lu}tт]{1,3})[-'’]?(?:нинг|даги|дан|да|га|ни|ning|dagi|dan|da|ga|ni)(?!\p{L})/gu;
const codeOf = (text) => { const bare = text.replace(CASE, '$1'); return (CODES.find(([, mark]) => mark.test(bare)) || [null])[0]; };
// «ст. 163, 165 и 171», «Articles 150 and 171», «170 va 171-modda» — каждая статья отдельно
const N = '\\d+(?:-\\d+)?';
// «ст. 5 и 10 дней»: число с единицей — срок или сумма, а не статья
const UNIT = '%|проц|дн|ден|сут|час|мес|недел|лет|год|сум|тыс|млн|раз|чел|рабоч|календ|БРВ|day|week|month|year|hour|percent|working|calendar|business|people|UZS|BCV';
const LIST = `(${N}(?:\\s*(?:,|и|and|or|или)\\s*${N}(?!\\d|\\.\\d|\\s*(?:${UNIT})))*)`;
const LIST_UZ = `(${N}(?:\\s*(?:,|va|ва|yoki|ёки)\\s*${N})*)`;
const CITE = {
  ст: new RegExp(`(?<![\\p{L}\\d-])(?:(?:ст\\.|st\\.|стать\\p{L}+|articles?|arts?\\.)\\s*${LIST}|${LIST_UZ}\\s?-?\\s?(?:модда|modda)\\p{L}*)`, 'giu'),
  п: /(?<![\p{L}\d-])(?:(?:п\.|пункт\p{L}*|clauses?|paragraphs?|points?|items?|b\.|p\.)\s*(\d[\d.]*)|(\d[\d.]*)\s?-?\s?(?:банд|band)(?!\p{L}*лик)\p{L}*)/giu,
};
const NEXT_CODE = /^\s*\(?((?:[FGEIUJ]PK|[ГФЭИУЖ]ПК|[TMFGNZ]K|[ТМФГНЗСЖУО]К|MJtK|KoAO|МЖтК|КоАО)(?!\p{L}))/u;

/**
 * Статьи (ст) и пункты (п), на которые ссылается текст: [{ number, kind, code, after, before }].
 * code — null, если кодекс рядом не назван; after и before — слова вокруг ссылки, по ним узнаём закон.
 */
const citesIn = (raw) => {
  const text = String(raw || '').replace(/\*\*/g, '');
  return Object.entries(CITE).flatMap(([kind, rx]) => {
    const found = [...text.matchAll(rx)];
    return found.flatMap((m, i) => {
      const end = m.index + m[0].length;
      const before = text.slice(Math.max(m.index - 160, i ? found[i - 1].index + found[i - 1][0].length : 0), m.index).split(/[.;]\s|\n/).pop();
      const after = text.slice(end, Math.min(end + 200, found[i + 1]?.index ?? text.length)).split(/[.;](?:\s|$)|\n/)[0];
      // по-узбекски кодекс стоит перед номером статьи («MKning 165-moddasi») или сразу после («171-modda GPK»), по-русски и по-английски — после него
      const near = m[2] ? (after.match(NEXT_CODE)?.[1] || before.slice(-70).split(')').pop()) : after.slice(0, 70).split(')')[0];
      return (m[1] || m[2]).match(kind === 'ст' ? /\d+(?:-\d+)?/g : /\d+(?:\.\d+)*/g).map((number) => ({ number, kind, code: codeOf(near), after, before }));
    });
  });
};

/** previous — статьи прошлых ответов, от нового к старому. Не уверены, какая статья имелась в виду, — не ставим никакой. */
const carrySources = (text, sources, previous) => {
  if (sources?.length || !previous.length) return sources || [];
  const known = previous.filter((s, i) => s.text && !s.missing && previous.findIndex((x) => x.ref === s.ref) === i)
    .map((s) => ({ s, ...citesIn(s.ref)[0] }));
  const picked = citesIn(text).map(({ number, kind, code }) => {
    const same = known.filter((k) => k.number === number && k.kind === kind && (!code || k.code === code));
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

module.exports = { citesIn, carrySources, withCarried };
