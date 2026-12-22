// Ответ ИИ может идти потоком строк JSON: сначала этапы работы ({stage, found}), последней строкой итог ({done, status, body}).
// Сервер, который отвечает по-старому одним JSON, тоже годится: этапов просто не будет.
export const linesOf = (text) => String(text || '').split('\n').map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);

// Число найденных статей приходит строкой {stage:'search', found}, а следом в той же порции уже идёт {stage:'write'}:
// берём последний этап и последнее названное found, иначе число терялось.
export const lastStage = (text) => {
  const stages = linesOf(text).filter((x) => x.stage);
  if (!stages.length) return null;
  const found = stages.filter((x) => x.found != null).pop()?.found;
  // список найденных статей живёт так же: последний непустой, пустая строка этапа его не стирает
  const sources = stages.filter((x) => Array.isArray(x.sources) && x.sources.length).pop()?.sources;
  // строки «что делаю сейчас» могут прийти пачкой в одной порции: отдаём все, страница ведёт их счёт сама
  const notes = stages.filter((x) => x.note).map((x) => ({ stage: x.stage, note: x.note }));
  // «пишу документ» приходит один раз до черновика: с этого момента черновик — текст документа, его место на листе
  const doc = stages.find((x) => x.doc)?.doc;
  const understood = stages.filter((x) => x.understood).pop()?.understood; // как ИИ понял вопрос — видно до конца ответа
  const lang = stages.find((x) => x.lang)?.lang; // язык хода приходит первой строкой
  return { ...stages[stages.length - 1], ...(lang && { lang }), ...(notes.length && { notes }), ...(found != null && { found }), ...(sources && { sources }), ...(doc && { doc }), ...(understood && { understood }) };
};

// Черновик ответа: порции {delta} подряд; {reset} — модель начала ответ заново, накопленное стираем.
export const draftOf = (text) => linesOf(text).reduce((draft, x) => (x.reset ? '' : x.delta ? draft + x.delta : draft), '');

export const resultOf = (data) => {
  if (typeof data !== 'string') return data;
  const end = linesOf(data).find((x) => x.done);
  if (!end) throw new Error('AI stream cut');
  // ошибка внутри потока выглядит для страницы так же, как обычный отказ сервера
  if (end.status >= 400) throw Object.assign(new Error(end.body?.error || 'AI error'), { response: { status: end.status, data: end.body } });
  return end.body;
};
