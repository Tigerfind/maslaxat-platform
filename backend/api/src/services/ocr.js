const { spawn } = require('child_process');

/**
 * Запасное чтение фото и сканов: Tesseract на этом же сервере (пакет и языки — в Dockerfile), наружу картинка не уходит.
 * TESSDATA_PREFIX — папка с языками, если она не системная.
 */
const LANGS = process.env.OCR_LANGS || 'rus+uzb+uzb_cyrl+eng';
const WAIT_MS = 60000;
const SURE = 60; // средняя уверенность в процентах: чёткий лист даёт 90+, ниже 60 — каша, по которой нельзя отвечать

/** Таблица слов Tesseract → строки текста и средняя уверенность. */
const linesOf = (tsv) => {
  const lines = new Map();
  let sum = 0;
  let count = 0;
  for (const row of tsv.split('\n').slice(1)) {
    const [level, , block, par, line, , , , , , conf, word] = row.split('\t');
    if (level === '5' && word?.trim()) {
      const key = `${block}.${par}.${line}`;
      lines.set(key, [...(lines.get(key) || []), word.trim()]);
      sum += Number(conf);
      count += 1;
    }
  }
  return { text: [...lines.values()].map((words) => words.join(' ')).join('\n'), sure: count ? sum / count : 0 };
};

/** Картинка (Buffer) → текст; неразборчивая — пустая строка. Нет Tesseract — ошибка. */
const readImage = (image) => new Promise((resolve, reject) => {
  // psm 1: сам определяет поворот — фото с телефона часто лежит боком
  const run = spawn('tesseract', ['stdin', 'stdout', '-l', LANGS, '--psm', '1', '-c', 'tessedit_create_tsv=1'], { timeout: WAIT_MS, stdio: ['pipe', 'pipe', 'ignore'] });
  const out = [];
  run.on('error', reject);
  run.stdin.on('error', () => {}); // процесс закрылся раньше картинки: причину скажет close
  run.stdout.on('data', (d) => out.push(d));
  run.on('close', (code) => {
    if (code !== 0) return reject(new Error(`tesseract exit ${code}`));
    const { text, sure } = linesOf(Buffer.concat(out).toString('utf8'));
    return resolve(sure >= SURE ? text : '');
  });
  run.stdin.end(image);
});

module.exports = { linesOf, readImage };
