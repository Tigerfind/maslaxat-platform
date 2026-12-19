/**
 * Сравнение двух версий договора (порт идеи Farmonix contract_compare): без ИИ, поэтому одни и те же два файла
 * всегда дают один результат. Текст → пункты по нумерации → пары пунктов (по номеру, при сдвиге нумерации по
 * похожести слов) → пословная разница и метки: деньги, сроки, ответственность.
 * shortcut: выделение жёлтым и скрытый текст в .docx не читаем (mammoth отдаёт только текст), сканы без текста не сравниваем;
 * понадобится — читать XML абзацев, как в Farmonix.
 */
const NUM = /^\s*(?:п\.?\s*)?(\d{1,3}(?:\.\d{1,3}){0,4})[.)]?\s+(?=\S)/;
const TAGS = [
  ['money', /(ндс|сум|стоимост|оплат|цен[аыуе]|тариф|usd|eur|долл|евро|%|процент|аванс|предоплат)/i],
  ['term', /(срок|дн[еяй]|день|недел|месяц|год[а-я]*|календарн|рабоч|не позднее|в течение|пролонг|продлева)/i],
  ['liability', /(ответствен|неустойк|пен[яиею](?![а-яё])|штраф|убытк|ущерб|возмещ|гарант|односторонн|расторг)/i],
];
const MAX_CHARS = 400000; // около 150 страниц: больше — это не договор, а квадратичное сравнение слов станет долгим
const MAX_CLAUSE_WORDS = 1500;

const squeeze = (s) => s.replace(/[ \t\u00a0]+/g, ' ').trim();
const words = (s) => s.toLowerCase().replace(/ё/g, 'е').match(/[\p{L}\p{N}]+/gu) || [];

/** Абзацы → пункты. Абзац без номера приклеивается к предыдущему пункту; текст до первого номера — преамбула. */
const clausesOf = (text) => {
  const clauses = [];
  for (const line of String(text).split(/\n+/).map(squeeze).filter(Boolean)) {
    const num = NUM.exec(line)?.[1];
    if (num || !clauses.length) clauses.push({ num: num || '', text: line });
    else clauses[clauses.length - 1].text += `\n${line}`;
  }
  return clauses;
};

// Номер пункта в похожесть не идёт: «3. Залог» и «3. Расторжение» — разные пункты
const body = (text) => squeeze(text.replace(NUM, ''));
const similarity = (a, b) => {
  const x = new Set(words(body(a)));
  const y = new Set(words(body(b)));
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const w of x) if (y.has(w)) common += 1;
  return common / (x.size + y.size - common);
};

/** Пословная разница: [{ op: 'same' | 'del' | 'add', text }]. Пробелы — часть слова слева. */
const wordDiff = (before, after) => {
  const a = before.match(/\S+\s*/g) || [];
  const b = after.match(/\S+\s*/g) || [];
  if (a.length > MAX_CLAUSE_WORDS || b.length > MAX_CLAUSE_WORDS) return [{ op: 'del', text: before }, { op: 'add', text: after }];
  const key = (w) => w.trim();
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) lcs[i][j] = key(a[i]) === key(b[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const out = [];
  const push = (op, text) => (out.length && out[out.length - 1].op === op ? (out[out.length - 1].text += text) : out.push({ op, text }));
  let i = 0; let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && key(a[i]) === key(b[j])) { push('same', b[j]); i += 1; j += 1; }
    else if (i < a.length && (j === b.length || lcs[i + 1][j] >= lcs[i][j + 1])) { push('del', a[i]); i += 1; } // сначала «было», потом «стало»
    else { push('add', b[j]); j += 1; }
  }
  return out;
};

// О чём пункт — по всему его тексту (в «3 000 000 → 3 500 000 сум» слово «сум» не менялось); number — поменялась сама цифра
const tagsOf = ({ diff, before = '', after = '' }) => {
  const changed = diff.filter((d) => d.op !== 'same').map((d) => d.text).join(' ');
  return TAGS.filter(([, re]) => re.test(`${before} ${after}`)).map(([name]) => name).concat(/\d/.test(changed) ? ['number'] : []);
};

/** Две версии текста → { summary, clauses }. Порядок — как во второй версии, удалённые пункты стоят на своём старом месте. */
const compareTexts = (beforeText, afterText) => {
  const before = clausesOf(beforeText);
  const after = clausesOf(afterText);
  const pair = new Map(); // индекс в after → индекс в before
  const taken = new Set();
  const link = (j, i) => { pair.set(j, i); taken.add(i); };
  after.forEach((c, j) => {
    const i = before.findIndex((b, at) => !taken.has(at) && b.num === c.num && (body(b.text) === body(c.text) || similarity(b.text, c.text) >= 0.3));
    if (i >= 0) link(j, i);
  });
  // Нумерация сдвинулась: ищем тот же пункт по тексту
  after.forEach((c, j) => {
    if (pair.has(j)) return;
    let best = -1; let score = 0.45;
    before.forEach((b, i) => { const s = taken.has(i) ? 0 : similarity(b.text, c.text); if (s >= score) { best = i; score = s; } });
    if (best >= 0) link(j, best);
  });

  const rows = [];
  let cursor = 0;
  const removedUpTo = (limit) => {
    for (; cursor < limit; cursor += 1) if (!taken.has(cursor)) rows.push({ num: before[cursor].num, status: 'removed', before: before[cursor].text, diff: [{ op: 'del', text: before[cursor].text }] });
  };
  after.forEach((c, j) => {
    if (!pair.has(j)) { rows.push({ num: c.num, status: 'added', after: c.text, diff: [{ op: 'add', text: c.text }] }); return; }
    const i = pair.get(j);
    removedUpTo(i);
    cursor = Math.max(cursor, i + 1);
    const b = before[i];
    const oldNum = b.num !== c.num ? b.num : undefined;
    // Поменялся только номер — это не правка условия
    if (body(b.text) === body(c.text)) { rows.push({ num: c.num, oldNum, status: 'same', after: c.text, diff: [{ op: 'same', text: c.text }] }); return; }
    rows.push({ num: c.num, oldNum, status: 'changed', before: b.text, after: c.text, diff: wordDiff(b.text, c.text) });
  });
  removedUpTo(before.length);
  const clauses = rows.map((r) => ({ ...r, tags: r.status === 'same' ? [] : tagsOf(r) }));
  const count = (status) => clauses.filter((c) => c.status === status).length;
  return { summary: { changed: count('changed'), added: count('added'), removed: count('removed'), same: count('same') }, clauses };
};

/** files: [{ path, name }, { path, name }] — старая и новая версия. */
const compareFiles = async (files) => {
  const { pagesOf } = require('./caseChain');
  const texts = [];
  for (const file of files) {
    const text = (await pagesOf(file)).map((p) => p.text).join('\n');
    if (text.replace(/\s/g, '').length < 20) throw Object.assign(new Error(`В файле «${file.name}» нет текста. Скан сравнить нельзя: загрузите DOCX или PDF с текстом.`), { status: 400 });
    if (text.length > MAX_CHARS) throw Object.assign(new Error(`Файл «${file.name}» слишком большой для сравнения.`), { status: 400 });
    texts.push(text);
  }
  return { before: { name: files[0].name }, after: { name: files[1].name }, ...compareTexts(texts[0], texts[1]) };
};

module.exports = { clausesOf, compareFiles, compareTexts, wordDiff };
