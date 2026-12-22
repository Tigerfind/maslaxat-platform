const { sequelize } = require('../models');
const { ensureTable, hasData } = require('./dataTable');
const studio = require('./studio');

/**
 * База законов РУз: статьи кодексов и законов с lex.uz в таблице law_articles.
 * Основной источник — lexbase на Mac Studio (обновляется каждую ночь). Без него — data/laws.jsonl.gz, если файл есть.
 */

const CODE_NAMES = {
  'Конституция': 'Конституция', 'ГК': 'Гражданский кодекс', 'ТК': 'Трудовой кодекс',
  'НК': 'Налоговый кодекс', 'УК': 'Уголовный кодекс', 'УПК': 'Уголовно-процессуальный кодекс',
  'ГПК': 'Гражданский процессуальный кодекс', 'ЭПК': 'Экономический процессуальный кодекс',
  'КоАО': 'Кодекс об административной ответственности', 'СК': 'Семейный кодекс',
  'ЖК': 'Жилищный кодекс', 'ЗК': 'Земельный кодекс', 'ГрК': 'Градостроительный кодекс',
  'ТамК': 'Таможенный кодекс', 'БК': 'Бюджетный кодекс', 'УИК': 'Уголовно-исполнительный кодекс',
  'КАС': 'Кодекс об административном судопроизводстве',
};

// Порядок важен: «уголовно-процессуальный» раньше «уголовный».
const CODE_PATTERNS = [
  ['УПК', 'УПК|JPK|уголовно[\\s-]*процессуальн[а-я]*\\s+кодекс[а-я]*'],
  ['УИК', 'УИК|уголовно[\\s-]*исполнительн[а-я]*\\s+кодекс[а-я]*'],
  ['ГПК', 'ГПК|FPK|гражданск[а-я]*\\s+процессуальн[а-я]*\\s+кодекс[а-я]*'],
  ['ЭПК', 'ЭПК|IPK|экономическ[а-я]*\\s+процессуальн[а-я]*\\s+кодекс[а-я]*'],
  ['КоАО', 'КоАО|MJtK|МЖтК|кодекс[а-я]*\\s+(?:республики\\s+узбекистан\\s+)?об\\s+административн[а-я]*\\s+ответственност[а-я]*'],
  ['КАС', 'КАС|кодекс[а-я]*\\s+(?:республики\\s+узбекистан\\s+)?об\\s+административн[а-я]*\\s+судопроизводств[а-я]*'],
  ['ГрК', 'ГрК|градостроительн[а-я]*\\s+кодекс[а-я]*'],
  ['ТамК', 'ТамК|таможенн[а-я]*\\s+кодекс[а-я]*'],
  ['ГК', 'ГК|FK|ФК|гражданск[а-я]*\\s+кодекс[а-я]*|fuqarolik\\s+kodeks[a-z]*'],
  ['ТК', 'ТК|MK|МК|трудов[а-я]*\\s+кодекс[а-я]*|mehnat\\s+kodeks[a-z]*'],
  ['НК', 'НК|SK|налогов[а-я]*\\s+кодекс[а-я]*|soliq\\s+kodeks[a-z]*'],
  ['УК', 'УК|JK|уголовн[а-я]*\\s+кодекс[а-я]*|jinoyat\\s+kodeks[a-z]*'],
  ['СК', 'СК|семейн[а-я]*\\s+кодекс[а-я]*|oila\\s+kodeks[a-z]*'],
  ['ЖК', 'ЖК|жилищн[а-я]*\\s+кодекс[а-я]*'],
  ['ЗК', 'ЗК|земельн[а-я]*\\s+кодекс[а-я]*'],
  ['БК', 'БК|бюджетн[а-я]*\\s+кодекс[а-я]*'],
  ['Конституция', 'конституци[а-я]*|konstitutsiya[a-z]*'],
];
const CODE_ALT = CODE_PATTERNS.map(([, p]) => `(?:${p})`).join('|');
const NUM = '\\d{1,4}(?:-\\d{1,3})?';
// «ст. 15 ГК РФ» — чужое право, такие ссылки не наши.
const FOREIGN = '(?!\\s*(?:РФ|Росси|РК|Казахстан|КР|Кыргыз|Беларус))';
const RU_REF = new RegExp(`(?<![\\p{L}\\d.])(?:статья|статьи|статье|статьёй|статьей|статью|ст\\.?)\\s*(${NUM})\\s+(${CODE_ALT})(?![\\p{L}])${FOREIGN}`, 'giu');
const UZ_REF = new RegExp(`(?<![\\p{L}\\d.])(${CODE_ALT})(?:ning|нинг)?\\s+(${NUM})\\s*-\\s*(?:modda|модда)\\p{L}*`, 'giu');
const LAW_REF = new RegExp(`(?<![\\p{L}\\d.])(?:статья|статьи|статье|статьёй|статьей|статью|ст\\.?)\\s*(${NUM})\\s+Закона(?:\\s+(?:РУз|Республики\\s+Узбекистан))?\\s+[«"]([^«»"]{3,200})[»"]`, 'giu');

// «ст. 163, 165 и 171 ТК» → «ст. 163 ТК, ст. 165 ТК, ст. 171 ТК»
const REF_LIST = new RegExp(`(?<![\\p{L}\\d.])(?:статьи|статей|статьям|статьями|статьях|ст\\.?(?:\\s*ст\\.?)?)\\s*(${NUM}(?:\\s*(?:,|и|или)\\s*${NUM})+)\\s+(${CODE_ALT})(?![\\p{L}])`, 'giu');
const spreadRefs = (text) => text.replace(REF_LIST, (_, nums, code) => nums.match(new RegExp(NUM, 'gu')).map((n) => `ст. ${n} ${code}`).join(', '));

const normalizeCode = (raw) => {
  const s = String(raw || '').trim().replace(/\s+/g, ' ').replace(/\s*(?:РУз|Республики Узбекистан)\.?$/i, '');
  const hit = CODE_PATTERNS.find(([, p]) => new RegExp(`^(?:${p})$`, 'iu').test(s));
  return hit ? hit[0] : null;
};

/** Ссылки на статьи в тексте: [{ code | law, num }], без повторов. */
const extractRefs = (text) => {
  const found = [];
  const src = spreadRefs(String(text || '').replace(/\*\*/g, ''));
  for (const m of src.matchAll(RU_REF)) found.push({ at: m.index, code: normalizeCode(m[2]), num: m[1] });
  for (const m of src.matchAll(UZ_REF)) found.push({ at: m.index, code: normalizeCode(m[1]), num: m[2] });
  for (const m of src.matchAll(LAW_REF)) found.push({ at: m.index, law: m[2].trim(), num: m[1] });
  const seen = new Set();
  return found.sort((a, b) => a.at - b.at).filter((r) => {
    const key = `${r.code || r.law.toLowerCase()}|${r.num}`;
    if (seen.has(key) || !(r.code || r.law)) return false;
    seen.add(key);
    return true;
  }).map(({ at, ...r }) => r);
};

const toNorm = (r) => ({
  id: r.id,
  ref: r.code === 'Конституция' ? `ст. ${r.num} Конституции РУз`
    : r.code ? `ст. ${r.num} ${r.code} РУз`
      : `${r.kind === 'article' ? 'ст.' : 'п.'} ${r.num} «${r.law}»`,
  code: r.code, law: r.law, num: r.num, title: r.title, text: r.text,
  active: r.active, url: r.url, edition: r.edition,
});

const rows = (sql, replacements) =>
  sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });

const COLS = 'id, code, law, kind, num, title, text, active, url, edition';

// ─── lexbase на Mac Studio ──────────────────────────────────

const cache = new Map(); // законы меняются раз в ночь, а спрашивают об одном и том же
const CACHE_MS = 6 * 3600 * 1000;

const cached = async (key, load) => {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return value;
};

const inForce = (editions) => {
  const iso = (d) => d.split('.').reverse().join('-');
  const today = new Date().toISOString().slice(0, 10);
  return (editions || []).find((d) => iso(d) <= today) || '';
};

const fromStudio = (n) => {
  const known = Boolean(CODE_NAMES[n.code]);
  const point = /^п\./.test(n.article);
  return toNorm({
    id: `${n.act_key}|${n.article}`, code: known ? n.code : '', law: known ? n.code_full : n.code,
    kind: point ? 'point' : 'article', num: String(n.article).replace(/^п\.\s*/, ''), title: n.title || '',
    text: n.text, active: n.status === 'active', url: n.url, edition: inForce(n.editions),
  });
};

// Только статьи, в которых lexbase уверена. Замер на бою 20.12.2026: посторонний вопрос («привет», «погода») даёт оценку до 0.16,
// нужная статья — от 0.2; когда в запросе есть сам рассказ человека, соседние по главе статьи идут на 20% и больше ниже первой.
// shortcut: пороги подобраны на девяти живых запросах, сменится модель оценки в lexbase — перемерить.
const SURE = 0.2;
const NEAR = 0.8;
const sureStudio = (query, { limit, code = '' }) => cached(`s|${code}|${limit}|${query}`, async () => {
  const { norms } = await studio.law('/v1/search', { query, limit, lang: 'ru', international: false, ...(code ? { code } : {}) });
  if (!norms.some((n) => typeof n.score === 'number')) return norms.map(fromStudio); // lexbase без оценок — как раньше
  const top = Math.max(...norms.map((n) => n.score || 0));
  return norms.filter((n) => n.score >= SURE && n.score >= top * NEAR).map(fromStudio);
});

const askStudio = (query, { limit, code = '' }) => cached(`q|${code}|${limit}|${query}`, async () =>
  (await studio.law('/v1/search', { query, limit, lang: 'ru', international: false, ...(code ? { code } : {}) })).norms.map(fromStudio));

const studioArticle = (code, num) => cached(`a|${code}|${num}`, async () => {
  try {
    return fromStudio(await studio.law(`/v1/article?${new URLSearchParams({ code, number: num })}`));
  } catch (err) {
    if (err.httpStatus === 404) return null;
    throw err;
  }
});

// kind: 'point' — пункт правил или постановления, а не статья с тем же номером
const getArticle = async ({ code, law, num, kind = 'article' }) => {
  const point = kind === 'point';
  if (studio.lawsReady()) {
    if (code) return studioArticle(code, num);
    const name = (s) => String(s).toLowerCase().replace(/ё/g, 'е').replace(/[«»"]/g, '').trim();
    return (await askStudio(point ? `пункт ${num} «${law}»` : `статья ${num} Закона «${law}»`, { limit: 20 })).find((n) => n.num === num && !n.code && /^п\./.test(n.ref) === point && name(n.law).includes(name(law))) || null;
  }
  const [r] = code
    ? await rows(`SELECT ${COLS} FROM law_articles WHERE code = :code AND num = :num AND kind = 'article' LIMIT 1`, { code, num })
    : await rows(`SELECT ${COLS} FROM law_articles
        WHERE code = '' AND kind = :kind AND num = :num AND lower(replace(law, 'ё', 'е')) LIKE :law
        ORDER BY length(law) LIMIT 1`,
    { num, kind, law: `%${String(law).toLowerCase().replace(/ё/g, 'е').replace(/[%_\\]/g, '')}%` });
  return r ? toNorm(r) : null;
};

const unique = (norms) => [...new Map(norms.map((n) => [n.id, n])).values()];

/**
 * Сумма по корням запроса «редкость слова × вес в статье».
 * Заголовок статьи весит больше названия закона, а оно — больше текста.
 */
const ranked = async (q, code, limit) => {
  const found = await rows(`
    WITH total AS (SELECT count(*)::float AS n FROM law_articles),
    words AS (SELECT lexeme FROM unnest(to_tsvector('russian', :q))),
    rare AS (
      SELECT w.lexeme, quote_literal(w.lexeme)::tsquery AS tq, ln(1 + total.n / count(a.id)) AS idf
      FROM words w CROSS JOIN total JOIN law_articles a ON a.tsv @@ quote_literal(w.lexeme)::tsquery
      GROUP BY w.lexeme, total.n ORDER BY idf DESC LIMIT 40
    ),
    scored AS (
      SELECT a.id, sum(rare.idf * ts_rank('{0.15,0.3,0.5,1.0}', a.tsv, rare.tq, 1))
        * (count(*)::float / (SELECT count(*) FROM rare)) * CASE WHEN a.code <> '' THEN 1.3 ELSE 1 END AS score
      FROM rare JOIN law_articles a ON a.tsv @@ rare.tq
      WHERE a.active AND (:code = '' OR a.code = :code)
      GROUP BY a.id ORDER BY score DESC LIMIT :limit
    )
    SELECT ${COLS.split(', ').map((c) => `a.${c}`).join(', ')} FROM scored JOIN law_articles a USING (id) ORDER BY scored.score DESC`,
  { q, code, limit });
  return found.map(toNorm);
};

// Как говорят люди → какими словами это названо в законе и в каком кодексе искать.
const EVERYDAY = [
  [/увол[иеья]|сократили|выгнали с работы/i, 'прекращение трудового договора по инициативе работодателя расторжение ст. 161 ТК', 'ТК'],
  [/зарплат|получк|не плат\S+ за работу/i, 'сроки выплаты заработной платы задержка', 'ТК'],
  [/отпуск/i, 'ежегодный трудовой отпуск предоставление', 'ТК'],
  [/беременн|декрет/i, 'гарантии беременным женщинам', 'ТК'],
  [/развод|развест|развож/i, 'расторжение брака в судебном порядке', 'СК'],
  [/дел(?:ить|[её]ж|им)\S* .*имуществ|раздел\S* имуществ/i, 'раздел общего имущества супругов', 'СК'],
  [/алимент/i, 'размер алиментов взыскиваемых на несовершеннолетних детей', 'СК'],
  [/в долг|взаймы|занял|одолжи|расписк|долг не|не возвраща\S+ (?:долг|деньги)/i, 'договор займа обязанность заемщика возвратить сумму займа', 'ГК'],
  [/затопи|залил|прот[её]к/i, 'возмещение вреда общие основания ответственности за причинение вреда', 'ГК'],
  [/заказал|не (?:привез|достав)|предоплат/i, 'права потребителя нарушение срока передачи предварительно оплаченного товара выполнения работы', ''],
  [/магазин|вернуть товар|бракован|сломан|гаранти\S+ ремонт/i, 'права потребителя товар с недостатками замена возврат', ''],
  [/съ[её]мн|снима[юе]\S* (?:квартир|дом|жиль)|хозя(?:ин|йка)|арендодател/i, 'договор найма жилого помещения расторжение выселение нанимателя', 'ЖК'],
  [/(?<![а-яё])гаи|дпс|гибдд|дорожн\S+ штраф|скорост|красный свет/i, 'нарушение водителями правил дорожного движения', 'КоАО'],
  [/завещание/i, 'завещание форма нотариально удостоверенное', 'ГК'],
  [/наследств|без завещан|(?<![а-яё])умер(?:ла|ли)?(?![а-яё])/i, 'первая очередь наследников по закону принятие наследства', 'ГК'],
  [/мошен|обманул|(?<![а-яё])кинули/i, 'мошенничество завладение чужим имуществом путем обмана', 'УК'],
  [/изби[лтв]|побо[ия]|ударил|(?<![а-яё])бь[её]т/i, 'умышленное причинение телесного повреждения насилие', 'УК'],
  [/укра[лд]|краж|вытащили/i, 'кража тайное хищение чужого имущества', 'УК'],
  [/авари|дтп|сбил[аи]? /i, 'ответственность за вред причиненный источником повышенной опасности', 'ГК'],
  [/снос|снести/i, 'изъятие земельного участка возмещение собственнику компенсация', ''],
  [/(?:откр|оформ|закр|регистр)\S* (?:ип(?![а-яё])|бизнес|фирм|ооо)/i, 'государственная регистрация субъектов предпринимательства', ''],
  [/оскорб|клевет/i, 'оскорбление клевета', ''],
  [/шум/i, 'нарушение требований по борьбе с бытовым шумом', 'КоАО'],
  [/травм/i, 'возмещение вреда причиненного жизни и здоровью', 'ГК'],
  [/чиновник|хокимият|на (?:мо\S+ )?(?:обращени|жалоб)/i, 'обращения физических и юридических лиц сроки рассмотрения обращений', ''],
  [/управляющ\S+ компани|тсж|крыш|подъезд/i, 'управление многоквартирным домом содержание общего имущества', ''],
  [/налог/i, 'налог на доходы физических лиц', 'НК'],
  [/задержа(?:ли|н)\S*|адвокат/i, 'права подозреваемого задержание защитник', 'УПК'],
];

const namedIn = async (q, limit) =>
  (await Promise.all(extractRefs(q).slice(0, limit).map(getArticle))).filter(Boolean);

/** Поиск словами закона (так спрашивает ИИ). «ст. 150 ГК» в запросе достаём по номеру: слова тут не помогут. */
const search = async (query, { limit = 8, code = '' } = {}) => {
  const q = String(query || '').slice(0, 2000);
  if (!q.trim()) return [];
  if (studio.lawsReady()) return unique([...await namedIn(q, limit), ...await askStudio(q, { limit, code })]).slice(0, limit);
  return unique([...await namedIn(q, limit), ...await ranked(q, code, limit)]).slice(0, limit);
};

/** Поиск по рассказу человека: без ИИ, поэтому житейские слова переводим на язык закона сами. */
const searchStory = async (story, limit = 5) => {
  const q = String(story || '').slice(0, 2000);
  const named = await namedIn(q, limit);
  if (studio.lawsReady()) {
    // Поиск там по смыслу, но житейское слово рядом со словами закона заметно поднимает нужную статью
    const topics = EVERYDAY.filter(([said]) => said.test(q)).slice(0, 2);
    // рассказ идёт в запрос вместе со словами закона: так оценка отделяет нужную статью от соседних по главе
    const lists = await Promise.all([...topics.map(([, words, code]) => sureStudio(`${q.slice(0, 300)}. ${words}`, { limit, code })), sureStudio(q, { limit })]);
    const mixed = Array.from({ length: limit }, (_, i) => lists.map((l) => l[i])).flat().filter(Boolean);
    return unique([...named, ...mixed]).slice(0, limit);
  }
  // База русская: в узбекском и английском тексте слова совпадут случайно и выдадут чужие статьи.
  const latin = (q.match(/[a-z]/gi) || []).length;
  if (/[ўқғҳ]/i.test(q) || latin > (q.match(/[а-яё]/gi) || []).length) return named;
  const topics = EVERYDAY.filter(([said]) => said.test(q)).slice(0, 3);
  const lists = await Promise.all(topics.map(([, words, code]) => ranked(words, code, limit)));
  const mixed = Array.from({ length: limit }, (_, i) => lists.map((l) => l[i])).flat().filter(Boolean);
  return unique([...named, ...mixed, ...(mixed.length < limit ? await ranked(q, '', limit) : [])]).slice(0, limit);
};

/** Загружает файл законов в Postgres, если его версия ещё не загружена. */
const ensureLoaded = () => ensureTable({
  file: 'laws.jsonl.gz', table: 'law_articles',
  fields: {
    act: 'text', code: 'text', law: 'text', kind: 'text', num: 'text', title: 'text', text: 'text',
    path: 'text', active: 'boolean', url: 'text', edition: 'text',
  },
  search: { A: 'title', B: 'law', C: 'path', D: 'text' }, indexes: ['code, num'],
});

/** Сколько текста в базе, которая отвечает сейчас. Studio считает фрагменты (точки индекса), своя таблица — статьи. */
const stats = async () => {
  if (studio.lawsReady()) {
    const h = await studio.law('/health');
    const d = /(\d{4})(\d{2})(\d{2})/.exec(h.collection || '');
    return { articles: null, fragments: h.points || null, updatedAt: d ? `${d[1]}-${d[2]}-${d[3]}` : null };
  }
  const [[row]] = await sequelize.query('SELECT count(*)::int AS n FROM law_articles');
  return { articles: row.n || null, fragments: null, updatedAt: null };
};

const available = () => studio.lawsReady() || hasData('laws.jsonl.gz');

module.exports = { CODE_NAMES, available, ensureLoaded, extractRefs, getArticle, normalizeCode, search, searchStory, stats };
