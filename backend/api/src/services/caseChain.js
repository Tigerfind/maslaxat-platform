const fs = require('fs');
const path = require('path');
const logger = require('../config/logger');

/**
 * Цепочка дела: что случилось, откуда это известно и что из чего следует (порт «Анализа досье» Farmonix).
 * Модель называет источник и цитату, но верим мы не ей: цитату, страницу и дату ищет в документе код.
 */
const squeeze = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]/gu, '');

/** Текст документа по страницам; у фото и сканов — пустой список: сверить цитату не с чем. */
const pagesOf = async ({ path: filePath, name }) => {
  const ext = path.extname(name || filePath).toLowerCase();
  try {
    if (ext === '.txt') return [{ text: fs.readFileSync(filePath, 'utf8') }];
    if (ext === '.docx') return [{ text: (await require('mammoth').extractRawText({ path: filePath })).value }];
    if (ext === '.pdf') {
      const { PDFParse } = require('pdf-parse');
      const parser = new PDFParse({ data: fs.readFileSync(filePath) });
      try {
        return (await parser.getText()).pages.map((p) => ({ page: p.num, text: p.text }));
      } finally {
        await parser.destroy();
      }
    }
  } catch (err) {
    logger.warn('Document text for quote check unavailable', { message: err.message });
  }
  return [];
};

// Русские, узбекские (кириллица и латиница) основы месяцев
const MONTHS = ['янв|yan', 'фев|fev', 'мар|mar', 'апр|apr', 'ма[йя]|may', 'июн|iyun', 'июл|iyul', 'авг|avg', 'сен|sen', 'окт|okt', 'ноя|noy', 'дек|dek'];

/** Стоит ли дата ДД.ММ.ГГГГ в тексте хоть в каком-то виде: 05.03.2026, 2026-03-05, «5» марта 2026, 2026 yil 5-mart. */
const hasDate = (date, text) => {
  const [, d, m, y] = date.match(/^(\d{2})\.(\d{2})\.(\d{4})$/) || [];
  if (!y || !MONTHS[m - 1]) return false;
  const day = `0?${Number(d)}`;
  const month = `(?:${MONTHS[m - 1]})`;
  return new RegExp(`(?<!\\d)(?:${day}\\W{0,3}0?${Number(m)}\\W{1,2}${y}|${y}\\W0?${Number(m)}\\W${day}|${day}\\W{0,4}${month}\\p{L}*\\W{0,3}${y}|${y}\\P{N}{0,8}${day}\\W{0,3}${month})`, 'iu').test(text);
};

const keyOf = (date) => ((date || '').match(/^\d{2}\.\d{2}\.\d{4}$/) ? date.split('.').reverse().join('') : null);

/** По датам; без даты: обязанность — за событием, из которого вытекает, остальное — за тем, после которого его назвала модель. */
const inOrder = (events) => {
  let last = '';
  const dated = new Map(events.map((e) => [e.id, keyOf(e.date)]));
  const origin = (e) => e.kind === 'duty' && e.from.map((f) => dated.get(f.id)).filter(Boolean).sort().pop();
  return events.map((e) => { last = keyOf(e.date) || origin(e) || last; return { e, key: last }; })
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)).map(({ e }) => e);
};

/**
 * Сверяет разбор с материалами дела. У события появляется proof:
 * document — цитата найдена в документе; scan — источник без текстового слоя, сверить может только человек;
 * words — известно со слов; missing — бумаги нет; check — источник назван, но подтверждения в нём нет.
 */
const prove = async (result, { files, description = '' }) => {
  const docs = await Promise.all(files.map(async (f) => ({
    name: f.name, pages: (await pagesOf(f)).filter((p) => squeeze(p.text)).map((p) => ({ ...p, flat: squeeze(p.text) })),
  })));
  const find = (quote, among = docs) => {
    const q = squeeze(quote);
    if (q.length < 8) return null;
    for (const doc of among) {
      const page = doc.pages.find((p) => p.flat.includes(q));
      if (page) return { name: doc.name, page: page.page };
      if (doc.pages.map((p) => p.flat).join('').includes(q)) return { name: doc.name }; // цитата на стыке страниц
    }
    return null;
  };
  const scans = docs.some((d) => !d.pages.length);

  // Числа из материалов дела подряд, без пробелов: сумму и срок, которых там нет, на доску не пускаем
  const told = [description, ...docs.flatMap((d) => d.pages.map((p) => p.text))].join('\n').replace(/(?<=\d)[\s.,'’](?=\d)/g, '');
  const spoken = (value) => {
    const nums = String(value).replace(/(?<=\d)[\s.,'’](?=\d)/g, '').match(/\d+/g) || [];
    return nums.length > 0 && nums.every((n) => told.includes(n));
  };

  const ids = new Map(result.chain.map((e) => [e.id, e.title]));
  const chain = inOrder(result.chain).map(({ source, quote, kind, from, who, to, due, state, amount, part, ...event }) => {
    const base = { ...event, ...(part && { part }), ...(amount && spoken(amount) && { amount }), ...(kind === 'duty' ? { duty: { who, to, due, state: state || 'open' } } : {}), from: from.filter((f) => ids.has(f.id) && f.id !== event.id) };
    if (kind === 'missing') return { ...base, proof: 'missing' };
    const named = docs.filter((d) => d.name === source);
    if (named.length && !named[0].pages.length) return { ...base, proof: 'scan', quote, source: { name: source } };
    const found = find(quote, named.length ? named : docs);
    if (found) {
      const text = docs.find((d) => d.name === found.name).pages.map((p) => p.text).join(' ');
      return { ...base, proof: !keyOf(event.date) || hasDate(event.date, text) ? 'document' : 'check', quote, source: found };
    }
    return named.length ? { ...base, proof: 'check', source: { name: source } } : { ...base, proof: 'words' };
  });

  // Участники: имя сверяем с документами и рассказом; нити — только к тем, кто есть, и к звеньям цепочки
  const material = squeeze([description, ...docs.flatMap((d) => d.pages.map((p) => p.text))].join(' '));
  const known = new Set([...(result.parties || []).map((p) => p?.id), ...ids.keys()]);
  const parties = (result.parties || []).filter((p) => /^p\d+$/.test(p?.id || '') && p.name).slice(0, 24).map(({ id, kind, name, role, side, ties }) => ({
    id, kind, name, role, side,
    seen: squeeze(name).length >= 3 && material.includes(squeeze(name).slice(0, 40)),
    ties: (ties || []).filter((x) => known.has(x.to) && x.to !== id).map((x) => ({ to: x.to, label: x.label || '' })),
  }));

  const risks = result.risks.map((r) => {
    const found = find(r.quote);
    if (found) return { ...r, source: found };
    // Выдуманную цитату не показываем; с фото сверить не можем, поэтому оставляем без источника
    return scans || (r.quote && squeeze(description).includes(squeeze(r.quote))) ? r : { ...r, quote: '' };
  });
  // Выжимка документа: факт с числом, которого в тексте нет, не храним; у скана сверить не с чем
  const digests = (result.digests || []).map(({ name, facts }) => {
    const doc = docs.find((d) => d.name === name);
    return doc && { name, facts: (facts || []).filter((f) => f && (!doc.pages.length || !/\d/.test(f) || spoken(f))).slice(0, 12).map((f) => f.slice(0, 240)) };
  }).filter(Boolean);
  return { ...result, chain, risks, parties, digests };
};

module.exports = { hasDate, inOrder, pagesOf, prove };
