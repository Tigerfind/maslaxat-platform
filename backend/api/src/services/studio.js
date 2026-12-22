const fs = require('fs');
const path = require('path');
const logger = require('../config/logger');

/**
 * Наш ИИ на Mac Studio: шлюз Qirol (Qwen 32B, чтение фото) и база законов lexbase. Те же адреса и ключи, что у Farmonix.
 * Особенности шлюза: Cloudflare рвёт ответ без первого байта через 100 с (поэтому поток и короткие запросы),
 * json_schema он не соблюдает (поэтому форму ответа проверяет fit).
 */
const aiReady = () => Boolean(process.env.AI_BASE_URL && process.env.AI_API_KEY);
const lawsReady = () => Boolean(process.env.LEXBASE_URL && process.env.LEXBASE_API_KEY);

const base = (url) => url.trim().replace(/\/+$/, '');

const request = async (url, key, body, { timeout, priority }, again = true) => {
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      Authorization: `Bearer ${key}`, 'Content-Type': 'application/json',
      ...(priority ? { 'X-FX-Priority': priority } : {}), // Farmonix идёт полосой interactive: его не задерживаем
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  }).catch((err) => {
    if (err.name === 'TimeoutError' || !again) throw err;
    return { ok: false, status: 502 }; // обрыв сети
  });
  if (!response.ok) {
    if (again && response.status >= 502) { // 524 тоже: прочитанное модель помнит, второй раз успеет
      await new Promise((r) => setTimeout(r, 2000));
      return request(url, key, body, { timeout, priority }, false);
    }
    const err = new Error(`Studio HTTP ${response.status}`);
    err.httpStatus = response.status;
    throw err;
  }
  return response;
};

const WARM_CHARS = 20000; // ≈ 35 с чтения: с запасом до 100 с, после которых Cloudflare рвёт запрос

/**
 * Ответ модели целиком; читаем потоком, чтобы длинный ответ не оборвался. Обрыв на лимите длины — ошибка.
 * Модель помнит начало прошлого запроса, поэтому длинный текст сначала даём прочитать порциями.
 */
const chat = async (params) => {
  const last = params.messages[params.messages.length - 1];
  for (let end = WARM_CHARS; last.content.length - end > WARM_CHARS / 2; end += WARM_CHARS) {
    await stream({ ...params, onText: undefined, maxTokens: 1, messages: [...params.messages.slice(0, -1), { ...last, content: last.content.slice(0, end) }] });
  }
  const { text, finish } = await stream(params);
  if (!text || finish !== 'stop') throw new Error(`Studio answer unusable: ${finish || 'cut'}`);
  return text;
};

/**
 * Что из недописанного ответа уже можно показать человеку: без размышлений модели (<think>), без оборванного тега
 * и без служебных строк в конце — «[КАТЕГОРИЯ: …]» и «Уточните: … | …» уходят на экран своими ячейками.
 */
const visibleDraft = (raw) => raw.replace(/<think>[\s\S]*?<\/think>/g, '').replace(/<think>[\s\S]*$/, '')
  .replace(/\n[ \t]*\**Уточните[\s\S]*$/, '').replace(/\[КАТЕГОРИЯ[\s\S]*$/, '').replace(/<[a-z/]*$/, '').trimStart();

const stream = async ({ system, messages, maxTokens = 2000, priority = 'inline', temperature = 0.2, onText }) => {
  const response = await request(`${base(process.env.AI_BASE_URL)}/chat/completions`, process.env.AI_API_KEY, {
    model: process.env.AI_MODEL || 'qirol-main', temperature, max_tokens: maxTokens, stream: true,
    messages: [{ role: 'system', content: system }, ...messages],
  }, { timeout: 290000, priority });
  let text = '';
  let tail = '';
  let finish = null;
  let sent = 0; // сколько знаков черновика уже отдано в onText
  const decoder = new TextDecoder();
  for await (const chunk of response.body) {
    const lines = (tail + decoder.decode(chunk, { stream: true })).split('\n');
    tail = lines.pop();
    for (const line of lines) {
      if (line.startsWith('data:') && !line.includes('[DONE]')) {
        const choice = JSON.parse(line.slice(5)).choices?.[0];
        text += choice?.delta?.content || '';
        finish = choice?.finish_reason || finish;
      }
    }
    if (onText) {
      // отдаём порциями по готовой строке или от 60 знаков: по букве слать незачем
      const draft = visibleDraft(text);
      if (draft.length - sent >= 60 || (draft.length > sent && draft.endsWith('\n'))) { onText(draft.slice(sent)); sent = draft.length; }
    }
  }
  if (onText && visibleDraft(text).length > sent) onText(visibleDraft(text).slice(sent));
  return { text: text.replace(/<think>[\s\S]*?<\/think>/g, '').trim(), finish };
};

/** Схема → образец для промпта: {"title":"строка","level":"high|medium|low"}. */
const sketch = (s) => {
  if (s.type === 'object') return Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, sketch(v)]));
  if (s.type === 'array') return [sketch(s.items)];
  return s.enum ? s.enum.join('|') : { string: 'строка', number: 0, integer: 0 }[s.type];
};

/** Приводит ответ к схеме. Мелочи чинит сам, смысловое расхождение — ошибка, модель ответит ещё раз. */
const fit = (value, s, at = 'ответ') => {
  if (s.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${at}: нужен объект`);
    return Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, fit(value[k], v, k)]));
  }
  if (s.type === 'array') return (value == null || value === '' ? [] : [].concat(value)).map((v) => fit(v, s.items, at));
  if (s.type === 'string') {
    const text = value == null ? '' : typeof value === 'object' ? Object.values(value).join('. ') : String(value).trim();
    if (!s.enum) return text;
    const hit = s.enum.find((e) => e.toLowerCase() === text.toLowerCase());
    if (hit !== undefined) return hit; // '' тоже ответ: прежнее `!hit` роняло разрешённое пустое значение
    // '' в перечне — поле необязательное: непонятное значение («—», «ждёт») стираем, а не роняем весь разбор (сбой 22.12)
    if (s.enum.includes('')) return '';
    throw new Error(`${at}: одно из ${s.enum.join(', ')}`);
  }
  const n = typeof value === 'number' ? value : parseFloat(String(value).replace(',', '.'));
  if (!Number.isFinite(n)) throw new Error(`${at}: нужно число`);
  return s.type === 'integer' ? Math.round(n) : n;
};

const json = async ({ schema, messages, ...params }) => {
  const last = messages[messages.length - 1];
  const ask = `${last.content}\n\nОтветь только одним объектом JSON, без пояснений, ровно с такими полями:\n${JSON.stringify(sketch(schema))}`;
  let problem = '';
  for (let attempt = 1; ; attempt += 1) {
    const text = await chat({
      ...params, messages: [...messages.slice(0, -1), { ...last, content: ask + (problem && `\n\nВ прошлый раз была ошибка: ${problem}. Исправь.`) }],
    });
    try {
      return fit(JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1).replace(/,\s*([}\]])/g, '$1')), schema);
    } catch (err) {
      if (attempt === 2) throw err;
      logger.warn('Studio JSON retry', { message: err.message });
      problem = err.message;
    }
  }
};

// ─── Чтение файлов ──────────────────────────────────────────

const read = new Map(); // распознанное фото: чат по делу читает одни и те же файлы

const vision = async (image) => {
  const response = await request(`${base(process.env.AI_BASE_URL)}/vision/extract`, process.env.AI_API_KEY,
    { image_b64: image.toString('base64'), language_hint: 'ru' }, { timeout: 95000, priority: 'inline' });
  return ((await response.json()).text || '').trim();
};

const MAX_SCAN_PAGES = 8;

/** Страница: сначала модель зрения на Studio; её нет или она не ответила — Tesseract на этом сервере. */
const pageText = async (image) => {
  if (aiReady()) {
    const text = await vision(image).catch((err) => { logger.warn('Vision failed, using local OCR', { message: err.message }); return ''; });
    if (text) return text;
  }
  return require('./ocr').readImage(image);
};

/** Текст фото или скана PDF. Не прочиталось — пустая строка. */
const readScan = async (filePath, name) => {
  const { size, mtimeMs } = fs.statSync(filePath);
  const key = `${filePath}|${size}|${mtimeMs}`;
  if (read.has(key)) return read.get(key);
  let pages = [];
  if (path.extname(name || filePath).toLowerCase() === '.pdf') {
    const { PDFParse } = require('pdf-parse');
    const parser = new PDFParse({ data: fs.readFileSync(filePath) });
    try {
      const shots = await parser.getScreenshot({ first: MAX_SCAN_PAGES, desiredWidth: 1200, imageBuffer: true, imageDataUrl: false });
      pages = shots.pages.map((p) => Buffer.from(p.data));
    } finally {
      await parser.destroy();
    }
  } else pages = [fs.readFileSync(filePath)];
  const texts = [];
  for (const page of pages) texts.push(await pageText(page));
  const text = texts.map((t, i) => (t && pages.length > 1 ? `[стр. ${i + 1}]\n${t}` : t)).filter(Boolean).join('\n\n');
  if (text) read.set(key, text);
  if (read.size > 100) read.delete(read.keys().next().value);
  return text;
};

// ─── Законы ─────────────────────────────────────────────────

const law = async (pathname, body) => (await request(`${base(process.env.LEXBASE_URL)}${pathname}`, process.env.LEXBASE_API_KEY, body, { timeout: 15000 })).json();

module.exports = { aiReady, chat, fit, json, law, lawsReady, readScan, sketch, visibleDraft };
