const dns = require('dns').promises;
const net = require('net');

/**
 * Человек прислал ссылку («посмотри по оферте») — читаем страницу или PDF и кладём её текст к вопросу.
 * Адрес приходит от пользователя, поэтому ходим только наружу: внутренние и служебные адреса закрыты,
 * каждый переход проверяется заново, размер и время ограничены.
 */
const LINK = /https?:\/\/[^\s<>"')\]]+/gi;
const WAIT_MS = 8000;
const MAX_BYTES = 3 * 1024 * 1024;
const HOPS = 3;
const BUDGET = 24000; // вместе с вопросом должно уложиться в 30 000 знаков, которые принимает Elex

const inner = (ip) => {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
  }
  const x = ip.toLowerCase();
  if (x.startsWith('::ffff:')) return inner(x.slice(7));
  return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('ff');
};

// shortcut: адрес проверяем до запроса, а fetch спрашивает DNS ещё раз — подмена ответа между ними возможна;
// закрыть — запрос по проверенному IP через свой agent, когда появится что защищать во внутренней сети
const outside = async (url) => {
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) return false;
  if (url.port && !['80', '443'].includes(url.port)) return false;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const ips = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((x) => x.address);
  return ips.length > 0 && !ips.some(inner);
};

const body = async (response) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > MAX_BYTES) throw new Error('too big');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
};

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', laquo: '«', raquo: '»', mdash: '—', ndash: '–' };
// shortcut: теги снимаем регулярками — тексту для модели хватает; нужен точный разбор вёрстки — ставить парсер
const htmlText = (html) => html
  .replace(/<(script|style|noscript|svg|nav|header|footer|form)\b[\s\S]*?<\/\1>/gi, ' ')
  .replace(/<\/(p|div|li|h\d|tr|section|article)>|<br\s*\/?>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? ' ');

const tidy = (text) => text.replace(/[ \t\u00a0]+/g, ' ').split('\n').map((x) => x.trim()).filter(Boolean).join('\n');

/** Текст по ссылке или null: не открылась, закрыта, не текст. */
const fetchText = async (link, fetcher = fetch) => {
  try {
    let url = new URL(link);
    for (let hop = 0; hop <= HOPS; hop += 1) {
      if (!await outside(url)) return null;
      const response = await fetcher(url, { redirect: 'manual', signal: AbortSignal.timeout(WAIT_MS), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; legal-assistant)', Accept: 'text/html,application/pdf,text/plain' } });
      if (response.status >= 300 && response.status < 400 && response.headers.get('location')) { url = new URL(response.headers.get('location'), url); continue; }
      if (!response.ok) return null;
      const type = (response.headers.get('content-type') || '').toLowerCase();
      const bytes = await body(response);
      if (type.includes('pdf')) {
        const { PDFParse } = require('pdf-parse');
        return tidy((await new PDFParse({ data: bytes }).getText()).text || '') || null;
      }
      if (!/html|text\/plain/.test(type)) return null;
      const raw = bytes.toString('utf8');
      return tidy(type.includes('html') ? htmlText(raw) : raw) || null;
    }
    return null;
  } catch (err) {
    return null;
  }
};

const words = (text) => new Set((String(text).toLowerCase().match(/[\p{L}\d]{4,}/gu) || []).map((w) => w.slice(0, 6)));

/** Длинную страницу сжимаем до нужного: абзацы, где есть слова вопроса, в исходном порядке. */
const pick = (text, question, budget) => {
  if (text.length <= budget) return text;
  const asked = words(question);
  const parts = [...new Set(text.split('\n'))].map((p, i) => ({ p, i, hit: [...words(p)].filter((w) => asked.has(w)).length }));
  const chosen = [];
  let room = budget;
  for (const part of [...parts].sort((a, b) => b.hit - a.hit || a.i - b.i)) {
    if (!part.hit) break; // дальше только абзацы не по вопросу
    if (part.p.length + 1 > room) continue;
    chosen.push(part); room -= part.p.length + 1;
    if (room < 80) break;
  }
  if (!chosen.length) return text.slice(0, budget); // слов вопроса на странице нет — отдаём начало
  return chosen.sort((a, b) => a.i - b.i).map((x) => x.p).join('\n');
};

const linksOf = (question) => [...new Set(String(question || '').match(LINK) || [])].slice(0, 2).map((x) => x.replace(/[.,;:!?]+$/, ''));

/**
 * Вопрос с текстом страниц по ссылкам из него. Не открылась — честно пишем это модели, чтобы она не выдумывала содержание.
 * onNote — строка для «хода работы» на экране.
 */
const withLinks = async (question, { fetcher, onNote = () => {} } = {}) => {
  const links = linksOf(question);
  if (!links.length) return question;
  const room = Math.floor(Math.max(1500, BUDGET - question.length) / links.length);
  let out = question;
  for (const link of links) {
    let host = link;
    try { host = new URL(link).hostname.replace(/^www\./, ''); } catch (err) { /* показываем как есть */ }
    onNote(`Читаю страницу ${host}`);
    const text = await fetchText(link, fetcher);
    out += text
      ? `\n\nТекст страницы ${link} (прочитан автоматически${text.length > room ? ', показаны части, относящиеся к вопросу' : ''}):\n${pick(text, question, room)}`
      : `\n\nСтраницу ${link} открыть не удалось: её содержание неизвестно, не пересказывай его. Попроси вставить текст документа сюда.`;
  }
  return out;
};

module.exports = { withLinks, fetchText, linksOf, pick, inner };
