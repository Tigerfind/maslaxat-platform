// Ход долгой работы ИИ (разбор дела, проверка документа) для экрана: этап, сколько статей нашлось и какие.
// shortcut: в памяти процесса — на Railway одна копия сервера; станет несколько — перенести в Redis
const progress = new Map();

/** onStage для legalAi: копит этап read → search → write(part) → check под ключом key. */
const tracker = (key) => (stage, data = {}) => {
  const was = progress.get(key) || {};
  const refs = data.sources ? data.sources.map((s) => s.ref).filter(Boolean).slice(0, 4) : was.refs;
  progress.set(key, {
    stage,
    found: data.found ?? was.found ?? null,
    refs: refs || [],
    part: data.part ?? (stage === 'write' ? was.part : null) ?? null,
  });
};

module.exports = { tracker, get: (key) => progress.get(key) || null, clear: (key) => progress.delete(key) };
