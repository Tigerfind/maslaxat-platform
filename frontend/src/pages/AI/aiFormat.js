/**
 * Утилиты для AI-ответов. Рендер markdown теперь делает components/MarkdownMessage
 * (react-markdown) — самописный renderRichText удалён как мёртвый код. Здесь остались:
 *  - stripMarkdown: плоский однострочный текст для заголовков бесед.
 */

// Убирает markdown-разметку для мест, где нужен ПЛОСКИЙ однострочный текст
// (заголовки бесед в сайдбаре): маркеры **/*, _, `, ~, #, >, и [текст](url) → текст.
export const stripMarkdown = (raw) => {
  if (!raw) return '';
  return String(raw)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

// Похоже ли на настоящий спор, а не на общий вопрос: есть файл, или человек рассказывает подробно,
// или названы предмет спора и цифра (сумма, дата). Считает код, без модели: это только повод предложить досье.
const DISPUTE = /(договор|суд|иск|претензи|уволи|увольнен|долг|штраф|расписк|аренд|развод|алимент|наследств|зарплат|шартнома|даъво|ишдан|қарз|contract|court|lawsuit|fired|debt|salary)/i;
// «Меня уволили», «мне не платят»: человек говорит о своём деле, а не спрашивает вообще — цифра тогда не нужна
const ABOUT_ME = /(?:^|[^a-zа-яёўқғҳ])(?:меня|мне|мной|мой|моя|моё|мою|моего|моей|нас|нам|наш|наша|наше|мени|менга|менинг|бизни|бизга|me|my|we|our|i)(?=$|[^a-zа-яёўқғҳ])/i;
// Судим по вопросу, на который сейчас ответили: длинная беседа из несвязанных вопросов спором не становится.
export const looksLikeDispute = (userTexts = []) => {
  const last = userTexts[userTexts.length - 1] || '';
  return last.includes('📎') || last.length >= 200 || (DISPUTE.test(last) && (/\d{2,}/.test(last) || ABOUT_ME.test(last)));
};

// Название дела из вопроса: первая фраза, не длиннее 60 знаков
export const caseTitleFrom = (text = '') => {
  const first = stripMarkdown(text).split(/[.!?\n]/)[0].trim();
  return first.length > 60 ? `${first.slice(0, 57).trim()}…` : first;
};

// ─── Оформление ответа ИИ ───
// Модель пишет ответ одним абзацем в известном порядке: вывод → почему по закону → что упускают → шаги «1) 2) 3)» →
// последствия → «Уточните: …». Раскладываем его на читаемые части кодом: слова не меняем и не переставляем,
// жирным выделяем только вывод и подписи. Не уверены в разборе — отдаём текст как есть.
const ABBR = /(?:^|[\s(«"])(?:ст|ч|п|пп|абз|гл|разд|т\.\s?д|т\.\s?п|т\.\s?е|им|ул|стр|руб|сум|тыс|млн|г|гг|см|др|пр)\.$/i;
export const sentencesOf = (text) => {
  const parts = String(text).trim().split(/(?<=[.!?…])\s+(?=[«"(]?[A-ZА-ЯЁЎҚҒҲ\d])/);
  return parts.reduce((out, part) => {
    const prev = out[out.length - 1];
    if (prev !== undefined && ABBR.test(prev)) out[out.length - 1] = `${prev} ${part}`; // «ст. 261» не конец фразы
    else out.push(part);
    return out;
  }, []);
};

const CAUTION = /^(часто упускают|нередко упускают|обычно упускают|часто забывают|важно|обратите внимание|учтите|имейте в виду|следует учитывать)/i;
const RISK = /^(если|при нарушении|в случае|иначе|в противном случае)(?![а-яё])[\s\S]*(штраф|пен[яи]|отказ|ответственност|взыскан|неустойк|конфискац|пропущен|пропуск|утрат|потеря)/i;
// узбекские и английские слова — для переведённых ответов: форма уточнений должна работать на всех трёх языках
const ASK = /^(уточните|сообщите|напишите|расскажите|подскажите|загрузите|aniqlashtiring|ayting|yozing|аниқлаштиринг|айтинг|ёзинг|please clarify|clarify|please specify|specify)(?![\p{L}])/iu;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// «…нужно: 1) подать, 2) оплатить, 3) получить.» → вступление и пункты; только при нумерации подряд с единицы
const stepsOf = (sentence) => {
  const marks = [...sentence.matchAll(/(?:^|[\s:;,(])(\d)\)\s/g)];
  if (marks.length < 2 || marks.some((m, i) => Number(m[1]) !== i + 1)) return null;
  const items = marks.map((m, i) => sentence.slice(m.index + m[0].length, marks[i + 1]?.index ?? sentence.length).replace(/[\s,;.]+$/, ''));
  if (items.some((x) => x.length < 3)) return null;
  return { intro: sentence.slice(0, marks[0].index).replace(/[\s:]+$/, ''), items: items.map(cap) };
};

const stems = (s) => new Set((String(s).toLowerCase().replace(/ё/g, 'е').match(/[a-zа-яўқғҳ]{5,}/g) || []).map((w) => w.slice(0, 5)));
const nums = (s) => new Set(String(s).match(/\d+(?:[.,]\d+)?/g) || []);
const shared = (a, b) => [...a].filter((x) => b.has(x)).length;

// Дословная фраза статьи, на которую опирается утверждение ответа. Только точная подстрока текста статьи;
// совпадение слабое или спорное — цитаты нет, человек откроет статью целиком.
export const quoteFor = (claim, source) => {
  const own = (String(source.ref).match(/\d+/) || [])[0];
  const claimNums = nums(claim); claimNums.delete(own);
  const claimStems = stems(claim);
  const scored = String(source.text || '').split(/\n+/).flatMap(sentencesOf) // заголовок статьи стоит отдельной строкой
    .map((s) => s.trim()).filter((s) => s.length >= 25 && s.length <= 320)
    .map((s) => { const n = shared(claimNums, nums(s)); const w = shared(claimStems, stems(s)); return { s, n, w, score: n * 5 + w * 2 }; })
    .sort((a, b) => b.score - a.score);
  const [best, next] = scored;
  if (!best || best.score < 9 || (!best.n && best.w < 4) || (next && best.score - next.score < 2)) return null;
  return best.s;
};

export const shapeAnswer = (raw, sources = []) => {
  const text = String(raw || '').trim();
  // у ответа уже есть своя разметка (списки, абзацы, выделения) — не трогаем
  if (!text || /\n\s*\n|^\s*(?:[-*•]|\d+[.)])\s|\*\*|^#+\s|^\s*\|/m.test(text)) return text; // и таблица («сравни два текста»)
  const list = sentencesOf(text);
  if (list.length < 3) return text;
  const blocks = [];
  let plain = [];
  const flush = () => { if (plain.length) { blocks.push(plain.join(' ')); plain = []; } };
  const used = new Set();
  list.forEach((s, i) => {
    const steps = stepsOf(s);
    if (i === 0) { blocks.push(`**${s}**`); return; }
    if (steps) { flush(); blocks.push(`${steps.intro ? `${steps.intro}:\n\n` : ''}${steps.items.map((x, n) => `${n + 1}. ${x}`).join('\n')}`); return; }
    if (ASK.test(s) && i >= list.length - 2) { flush(); const cut = s.indexOf(':'); blocks.push(cut > 0 && cut < 24 ? `**${s.slice(0, cut + 1)}**${s.slice(cut + 1)}` : s); return; }
    if (CAUTION.test(s) || RISK.test(s)) { flush(); blocks.push(`*${s}*`); return; }
    plain.push(s);
    // после фразы со ссылкой на статью — её дословные слова, один раз на статью
    const src = sources.find((x) => !x.missing && x.text && !used.has(x.ref) && new RegExp(`ст\\.\\s?${(String(x.ref).match(/\d+/) || ['—'])[0]}(?!\\d)`, 'i').test(s));
    const quote = src && quoteFor(s, src);
    if (quote) { used.add(src.ref); flush(); blocks.push(`> «${quote.replace(/^[«"]|[»"]$/g, '')}»\n> — ${src.ref}`); }
  });
  flush();
  return blocks.join('\n\n');
};

// Сроки и суммы — то, что человек ищет глазами: «10 дней», «два месяца», «5 БРВ», «600 тыс. сумов». Год («2026 года») не срок.
const COUNT = '(?:\\d{1,3}(?:[ \u00a0]\\d{3})+|\\d+(?:[.,]\\d+)?|од(?:ин|ного|на|ной|ну)|дв(?:а|е|ух|умя)|тр(?:и|[её]х)|четыр(?:е|[её]х)|пят[ьи]|шест[ьи]|сем[ьи]|вос[её]?м[ьи]|девят[ьи]|десят[ьи]|пятнадцат[ьи]|тридцат[ьи]|two|three|four|five|six|seven|ten|fifteen|thirty|ikki|uch|to[ʻ\'‘’`]rt|besh|olti|yetti|икки|уч|тўрт|беш|олти|етти)';
const MEASURE = "(?:(?:рабоч|календарн|банковск)\\p{L}+\\s)?(?:дн(?:я|ей|ь)|сут(?:ки|ок)|недел\\p{L}+|месяц\\p{L}*|лет|год(?:а|ом)?|час(?:а|ов)?|(?:(?:тыс|млн|млрд)\\.?\\s)?сум\\p{L}*|БРВ|кун|ой|йил|сўм|(?:ish\\s)?kun|oy|yil|so[ʻ'‘’`]m|(?:(?:working|business|calendar)\\s)?days?|weeks?|months?|years?)";
const FIGURE = new RegExp(`(?<![\\p{L}\\d.,-])(?!\\d{4}\\s(?:год|йил|yil))(?:${COUNT}(?:\\s?[–-]\\s?\\d+)?\\s${MEASURE}|\\d+(?:[.,]\\d+)?\\s?%)(?!\\p{L})`, 'giu');
const LAW_TITLE = /(?<![*\p{L}])«(?:О|Об|Обо)\s[^»\n]{4,90}»(?!\*)/gu;

/**
 * Акценты в тексте ответа: сроки и суммы жирным (не больше трёх на абзац, иначе не выделяется ничего), названия законов курсивом.
 * Слова не меняем. Где модель выделила сама, а также цитаты, заголовки и таблицы — не трогаем.
 */
export const accent = (raw) => String(raw || '').split('\n').map((line) => {
  const body = line.replace(/^\s*\*\s/, '');
  if (/^\s*(?:[>#|`]|$)/.test(body)) return line;
  const titled = (x) => x.replace(LAW_TITLE, (hit) => `*${hit.replace(/\*\*/g, '')}*`);
  // модель уже выделила что-то в строке — сроки не трогаем, но название закона курсивом ставим: иначе в ответах Elex курсива нет совсем
  if (/\*/.test(body)) return titled(line);
  let left = 3;
  return titled(line.replace(FIGURE, (hit) => (left-- > 0 ? `**${hit}**` : hit)));
}).join('\n');

/**
 * На что ИИ просит ответить: «Уточните: какие товары вы ввозите, их стоимость и код ТН ВЭД» → три пункта.
 * Из них собирается заготовка ответа, чтобы человек не перепечатывал вопросы.
 */
export const askPoints = (raw) => {
  const last = sentencesOf(String(raw || '')).slice(-2).find((s) => ASK.test(s.trim()) && !/^загрузите/i.test(s.trim()));
  const cut = last ? last.indexOf(':') : -1;
  if (cut < 0) return [];
  return last.slice(cut + 1).replace(/[.?!\s]+$/, '').split(/\s*[,;]\s*|\s+(?:и|va|ва|and)\s+/i)
    .map((x) => x.trim()).filter((x) => x.length > 2)
    .map((x) => x[0].toUpperCase() + x.slice(1));
};

/** Какие бумаги ИИ просит приложить: последняя строка ответа «Загрузите: договор, приказ». */
export const wantsFiles = (raw) => (String(raw || '').trim().split('\n').pop().match(/^Загрузите:\s*(.+?)[.\s]*$/i) || [])[1] || '';

/**
 * Радар рисков из ответа («- 🔴 что → чем грозит → как закрыть»): цветной кружок заменяем словом —
 * слово понятно без легенды и читается с экрана вслух. Текст пункта не трогаем.
 */
export const radarWords = (raw, [danger, fixable, fine]) => String(raw || '')
  .replace(/^(\s*[-*]\s*)(🔴|🟡|🟢)\s*/gmu, (_, lead, sign) => `${lead}**${{ '🔴': danger, '🟡': fixable, '🟢': fine }[sign]}.** `);

/**
 * Язык ответа ИИ по его тексту: 'ru' | 'uz' (кириллица) | 'uzl' (латиница) | 'en'.
 * Нужен подписям вокруг ответа: человек с русским интерфейсом может спросить по-узбекски или по-английски.
 */
const UZ_CYR = /[ўқғҳ]|(?:^|\s)(учун|билан|керак|эмас|бўйича|мумкин|ҳам|лекин|агар)(?=\s|[.,])/i;
const UZ_LAT = /[oOgG][ʻ‘'`’]|(?:^|\s)(uchun|bilan|kerak|emas|mumkin|lekin|agar|yoki|qonun)(?=\s|[.,])/;
export const langOf = (raw) => {
  const text = stripMarkdown(String(raw || '')).replace(/«[^»]*»/g, ' '); // цитаты закона всегда русские
  const cyr = (text.match(/[а-яёўқғҳ]/gi) || []).length;
  const lat = (text.match(/[a-z]/gi) || []).length;
  if (lat > cyr) return UZ_LAT.test(text) ? 'uzl' : 'en';
  return UZ_CYR.test(text) ? 'uz' : 'ru';
};
