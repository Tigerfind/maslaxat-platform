const { foreign } = require('./fitLang');
const { isInner } = require('../innerWords');

// Служебные строки elex «ДАЛЬШЕ: документ | …» и «УТОЧНИТЬ: …»: в узбекском ответе ключевое слово приходит латиницей («DALSHE: hujjat | …»),
// и elex её не узнаёт. Только заглавными и с «|»: обычная фраза «Дальше: подайте иск» остаётся.
const KEY = "(?:[ДD][АA][ЛL](?:Ь|['’‘ʻ`])?(?:Ш|SH)[ЕE]|УТОЧНИТЬ|UTOCHNIT['’‘ʻ`]?)";
const LINE = new RegExp(`^[ \\t>*_-]*${KEY}[ *_]*:[^\\n|]*\\|.*$`, 'u');
const BEGINS = new RegExp(`(?:^|\\n)[ \\t>*_-]*${KEY}[^\\n]*$`, 'u');

const dropService = (text) => {
  const lines = String(text || '').split('\n');
  const kept = lines.filter((l) => !LINE.test(l));
  return kept.length === lines.length ? text : kept.join('\n').trimEnd();
};

const ENOUGH = 60; // стольких знаков хватает, чтобы узнать язык черновика

/**
 * Живой ход на языке хода. elex иногда пишет черновик и «как понял вопрос» по-русски, хотя спросили на другом языке:
 * такое не показываем (этап при этом идёт), готовый ответ переведёт fitLang. Черновик отдаём целыми фразами —
 * так из него выпадают служебная строка и внутренние слова. Черновик документа не трогаем: язык бумаги выбирает человек.
 */
const liveLang = (lang, onStage) => {
  let held = ''; // ещё не отдано
  let ok = false; // язык черновика проверен
  let paper = false;
  return (stage, data = {}) => {
    if (data.doc) paper = true;
    if (data.doc || data.reset) { held = ''; ok = false; }
    if (data.understood && (foreign(data.understood, lang) || isInner(data.understood))) return onStage(stage, {});
    if (typeof data.delta !== 'string' || paper) return onStage(stage, data);
    held += data.delta;
    if (!ok && (held.trim().length < ENOUGH || foreign(held, lang))) return onStage(stage, {});
    ok = true;
    const end = Math.max(held.lastIndexOf('\n') + 1, BEGINS.test(held) ? 0 : [...held.matchAll(/[.!?…:;]\s+/g)].reduce((at, m) => m.index + m[0].length, 0));
    const ready = held.slice(0, end);
    held = held.slice(end);
    const delta = ready.split('\n').filter((l) => !LINE.test(l))
      .map((l) => (isInner(l) ? l.split(/(?<=[.!?…]\s)/).filter((s) => !isInner(s)).join('') : l)).join('\n');
    return onStage(stage, delta ? { ...data, delta } : {});
  };
};

module.exports = { dropService, liveLang };
