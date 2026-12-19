const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const JSZip = require('jszip');
const { inCase } = require('./declension');

const MAX_CHARS = 60000; // столько же принимает сохранение в Word
const fail = (status, message) => Object.assign(new Error(message), { status });

// Пробелом считаются [ФИО], {{ФИО}}, {ФИО}, <<ФИО>>, «____ (ФИО)» и просто «____» или «……» — такие нумеруются по порядку в документе
const GAP = /\[([^\]\n]{1,80})\]|\{\{\s*([^{}\n]{1,80}?)\s*\}\}|\{\s*([^{}\n]{1,80}?)\s*\}|<<\s*([^<>\n]{1,80}?)\s*>>|_{3,}\s*\(([^()\n]{1,80})\)|_{3,}|\.{5,}|…{2,}/g;
/** Пробелы одного абзаца. counter общий на документ: лист и заполнение файла считают безымянные пробелы одинаково. */
const gapsOf = (text, counter) => [...text.matchAll(GAP)].map((m) => ({
  start: m.index, end: m.index + m[0].length,
  hint: (m[1] || m[2] || m[3] || m[4] || m[5] || `пропуск ${++counter.n}`).replace(/\s+/g, ' ').trim(),
}));

/** Текст своего шаблона → лист с пробелами, как у черновика («# » название, «## » раздел, [подсказка] — пробел). */
const sheetOf = (text) => {
  const counter = { n: 0 };
  const lines = String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const body = lines.map((raw, i) => {
    const line = gapsOf(raw, counter).reduceRight((out, g) => `${out.slice(0, g.start)}[${g.hint}]${out.slice(g.end)}`, raw);
    if (/^[#>]/.test(line)) return line.replace(/^[#>\s]+/, ''); // значки разметки листа в чужом тексте не нужны
    if (i === 0 && line.length <= 120 && !line.includes('[')) return `# ${line}`;
    if (line.length <= 80 && /\p{L}/u.test(line) && line === line.toUpperCase() && !line.includes('[')) return `## ${line}`;
    return line;
  }).join('\n');
  if (body.replace(/\s/g, '').length < 20) throw fail(400, 'В файле нет текста. Нужен DOCX с текстом, а не скан.');
  if (body.length > MAX_CHARS) throw fail(400, 'Шаблон слишком длинный: до 60 000 знаков.');
  return { body, blanks: blanksOf(body).length };
};
const blanksOf = (body) => [...new Set([...body.matchAll(/\[([^\]\n]{1,80})\]/g)].map((m) => m[1]))];
const fillText = (body, values) => body.replace(/\[([^\]\n]{1,80})\]/g, (gap, hint, at) => (values[hint] ? inCase(values[hint], body.slice(Math.max(0, at - 40), at)) : gap));

/** Как каждое пустое место листа встанет в файле: строка, если имя сменит падеж, иначе null. Порядок — как на листе. */
const formsOf = (body, values) => [...body.matchAll(/\[([^\]\n]{1,80})\]/g)].map((gap) => {
  const value = values[gap[1]];
  const form = value && inCase(value, body.slice(Math.max(0, gap.index - 40), gap.index));
  return form && form !== value ? form : null;
});

/** Значения с листа: только строки, без управляющих символов, с разумными границами. */
const cleanValues = (values) => Object.fromEntries(Object.entries(values && typeof values === 'object' ? values : {}).slice(0, 300)
  .map(([hint, value]) => [String(hint).slice(0, 80), String(value ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, 500)]).filter(([, value]) => value));

const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const encode = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const TEXT_NODE = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;

// Word режет текст абзаца на куски с разным оформлением, и пробел может лежать в нескольких: значение ставим в кусок, где пробел начался, остаток пробела убираем
const fillParagraph = (xml, values, counter) => {
  const texts = [...xml.matchAll(TEXT_NODE)].map((m) => decode(m[1]));
  const whole = texts.join('');
  const gaps = gapsOf(whole, counter).filter((g) => values[g.hint]);
  if (!gaps.length) return xml;
  for (const gap of gaps.reverse()) {
    let offset = 0;
    for (let i = 0; i < texts.length; i += 1) {
      const from = Math.max(gap.start, offset) - offset;
      const to = Math.min(gap.end, offset + texts[i].length) - offset;
      const first = gap.start >= offset && gap.start < offset + texts[i].length;
      offset += texts[i].length;
      if (first || from < to) texts[i] = texts[i].slice(0, from) + (first ? inCase(values[gap.hint], whole.slice(Math.max(0, gap.start - 40), gap.start)) : '') + texts[i].slice(Math.max(from, to));
    }
  }
  let i = 0;
  return xml.replace(TEXT_NODE, () => `<w:t xml:space="preserve">${encode(texts[i++])}</w:t>`);
};

/**
 * Значения подставляются в исходный файл: шрифты, таблицы и бланк остаются как были. Незаполненные пробелы не трогаем.
 * shortcut: колонтитулы, сноски и надписи внутри фигур не заполняются (их нет и на листе); понадобятся — пройти так же word/header*.xml.
 */
const fillDocx = async (buffer, rawValues) => {
  const values = cleanValues(rawValues);
  const zip = await JSZip.loadAsync(buffer).catch(() => { throw fail(400, 'Файл шаблона повреждён'); });
  const main = zip.file('word/document.xml');
  if (!main) throw fail(400, 'Файл шаблона повреждён');
  const counter = { n: 0 };
  zip.file('word/document.xml', (await main.async('string')).replace(/<w:p[ >][\s\S]*?<\/w:p>/g, (p) => fillParagraph(p, values, counter)));
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
};

/** Готовый Word → запись в «Документах» человека, в пределах его хранилища. */
const storeDocx = async (userId, rawTitle, buffer, category, ext = 'docx') => {
  const { Document } = require('../models');
  const { createWithinUploadQuota } = require('./uploadSecurity');
  const title = String(rawTitle || '').replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Документ';
  const filePath = path.join(process.env.UPLOAD_DIR || './uploads', `${Date.now()}-${crypto.randomInt(1e9)}.${ext}`);
  await fs.promises.writeFile(filePath, buffer);
  const document = await createWithinUploadQuota({
    Model: Document, where: { userId }, maxFiles: 100, maxBytes: 250 * 1024 * 1024,
    values: { userId, name: `${title}.${ext}`, type: ext.toUpperCase(), size: buffer.length, path: filePath, status: 'pending', category },
  }).catch((err) => { fs.promises.unlink(filePath).catch(() => {}); throw err; });
  if (!document) { fs.promises.unlink(filePath).catch(() => {}); throw fail(413, 'Превышен лимит хранилища документов'); }
  return document;
};

/** Свой DOCX-шаблон человека: запись и текст. Чужой и несуществующий неотличимы. */
const loadTemplate = async (userId, id) => {
  const { Document } = require('../models');
  const document = await Document.findOne({ where: { id, userId } });
  if (!document || !document.path || !fs.existsSync(document.path)) throw fail(404, 'Документ не найден');
  if (path.extname(document.name || '').toLowerCase() !== '.docx') throw fail(400, 'Шаблоном может быть только файл DOCX');
  const pages = await require('./caseChain').pagesOf({ path: document.path, name: document.name });
  return { document, title: path.basename(document.name, path.extname(document.name)), ...sheetOf(pages.map((p) => p.text).join('\n')) };
};

module.exports = { blanksOf, cleanValues, fillDocx, fillText, formsOf, loadTemplate, sheetOf, storeDocx };
