/**
 * Один вход для всех движков ИИ-чата. Какой отвечает — решает AI_ENGINE:
 * current (по умолчанию) — нынешний legalAi; elex — Elex за AI Gate; mock — готовые ответы, только вне production.
 * Любой движок возвращает { reply, category, sources, blocks? }; blocks — ячейки ответа, проверяются здесь.
 */
const ENGINES = { current: () => require('./current'), elex: () => require('./elex'), mock: () => require('./mock') };

const engineName = () => {
  const name = process.env.AI_ENGINE || 'current';
  if (!ENGINES[name] || (name === 'mock' && process.env.NODE_ENV === 'production')) return 'current';
  return name;
};

const str = (v, max = 2000) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
// объект только из известных строковых полей; пустой — выбрасываем
const pick = (o, keys) => {
  if (!o || typeof o !== 'object') return undefined;
  const out = {};
  keys.forEach((k) => { const v = str(o[k]); if (v) out[k] = v; });
  return Object.keys(out).length ? out : undefined;
};
const rows = (list, make) => {
  const out = Array.isArray(list) ? list.slice(0, 12).map(make).filter(Boolean) : [];
  return out.length ? out : undefined;
};

/** Ячейки ответа от движка: неизвестные поля отбрасываем, битый блок убираем, ответ не роняем. */
const cleanBlocks = (b) => {
  if (!b || typeof b !== 'object') return null;
  const out = {
    verdict: str(b.verdict, 600),
    why: str(b.why, 6000),
    example: str(b.example),
    risks: rows(b.risks, (r) => { const x = pick(r, ['what', 'threat', 'fix']); return x && x.what ? { level: ['high', 'medium', 'low'].includes(r.level) ? r.level : 'medium', ...x } : null; }),
    steps: rows(b.steps, (s) => { const x = pick(s, ['title', 'where', 'docs', 'term', 'payment', 'pay', 'basis']); return x && x.title ? x : null; }),
    deadlines: rows(b.deadlines, (d) => { const x = pick(d, ['date', 'what', 'ifMissed']); return x && /^\d{4}-\d{2}-\d{2}$/.test(x.date || '') ? x : null; }),
    unverified: rows(b.unverified, (u) => str(u, 500)),
    // input: вариант требует ввода (ссылка или текст) — экран открывает поле, а не отправляет нажатие в ИИ
    // questions: вопросы перед документом одной карточкой (до трёх, варианты могут быть пустыми — тогда поле ввода); skip — «составить без ответов»
    clarify: (() => {
      const c = b.clarify || {};
      const options = rows(c.options, (o) => str(o, 120));
      const question = str(c.question, 300);
      // вариант — строка или { label, hint, recommended }: hint — что это и чем хорошо, одной строкой; рекомендованный — один на вопрос
      const option = (o) => (typeof o === 'string' ? { label: str(o, 120) } : o && typeof o === 'object' ? { label: str(o.label, 120), hint: str(o.hint, 200), recommended: o.recommended === true } : {});
      const questions = rows(c.questions, (q) => {
        const text = str(q && q.question, 300);
        if (!text) return null;
        const opts = (Array.isArray(q.options) ? q.options : []).map(option).filter((o) => o.label).slice(0, 5);
        const hints = opts.map((o) => o.hint || '');
        const recommended = opts.find((o) => o.recommended)?.label;
        return { question: text, options: opts.map((o) => o.label), ...(hints.some(Boolean) && { hints }), ...(recommended && { recommended }), ...(str(q.why, 200) && { why: str(q.why, 200) }) };
      });
      if (!question || !(questions || (options && options.length >= 2))) return undefined;
      return { question, options: (options || []).slice(0, 5), ...(['url', 'text'].includes(c.input) && { input: c.input }), ...(questions && { questions: questions.slice(0, 3), skip: str(c.skip, 120) }) };
    })(),
    // следующий шаг с равной по заметности кнопкой отказа; вид решает, что делает нажатие на экране
    offer: (() => { const o = b.offer || {}; const label = str(o.label, 200); return label && ['document', 'review', 'deadline', 'lawyer'].includes(o.kind) ? { kind: o.kind, label, known: str(o.known, 300), decline: str(o.decline, 80), ...(/^\d{4}-\d{2}-\d{2}$/.test(o.date || '') && { date: o.date }) } : undefined; })(),
    // общий формат ответа: как поняли вопрос, от чего зависит вывод, разделы проверки присланного текста, оговорка, готовое действие
    // подпись «Понял вопрос так» ставит экран; Elex иногда начинает с неё и само поле — вторую убираем
    understood: str(String(b.understood || '').replace(/^\s*(?:Понял\S* (?:ваш )?вопрос так|Савол\S* шундай тушундим|Savol\S* shunday tushundim|I (?:read|understood) (?:the|your) question as)\s*:\s*/iu, ''), 400),
    advice: str(b.advice, 1200), // как выгоднее по закону — сразу после вывода
    depends: str(b.depends, 1500),
    sections: rows(b.sections, (x) => { const y = pick(x, ['title', 'text']); return y && y.title && y.text ? y : null; }),
    note: str(b.note, 600),
    action: (() => { const label = str(b.action && b.action.label, 160); return label ? { label } : undefined; })(),
    next: str(b.next, 300), // следующий шаг кнопкой: текст уходит обычным сообщением в ту же беседу
    // готовый документ: имя файла и сам Word в base64
    document: b.document && str(b.document.filename, 120) && /^[A-Za-z0-9+/]{100,400000}={0,2}$/.test(b.document.docx || '') ? { filename: b.document.filename, docx: b.document.docx } : undefined,
    lawyer: pick(b.lawyer, ['reason', 'specialization']),
  };
  Object.keys(out).forEach((k) => out[k] === undefined && delete out[k]);
  return Object.keys(out).length ? out : null;
};

/**
 * Уточняющий вопрос из текста ответа: последняя строка «Уточните: вопрос? | вариант | вариант».
 * Возвращает текст без этой строки и { question, options }; строка не по форме остаётся в тексте как была.
 */
const clarifyFromText = (text) => {
  const m = String(text || '').match(/\n[ \t]*\**Уточните:?\**:?[ \t]*([^\n]+?)[ \t]*$/);
  const [question, ...options] = m ? m[1].split('|').map((x) => x.replace(/\*\*/g, '').trim()).filter(Boolean) : [];
  if (!question || options.length < 2 || options.length > 5) return { text, clarify: null };
  const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1); // модель пишет варианты со строчной
  return { text: text.slice(0, m.index).trimEnd(), clarify: { question: cap(question), options: options.map(cap) } };
};

const ask = async (input) => {
  const engine = engineName();
  // ссылка в вопросе: читаем страницу и отдаём её текст движку; в беседе остаётся вопрос как написал человек
  const question = await require('../linkText').withLinks(input.question, { onNote: (note) => input.onStage?.('read', { note }) });
  const answer = await ENGINES[engine]().ask(question === input.question ? input : { ...input, question });
  const out = { engine, ...answer, blocks: cleanBlocks(answer.blocks) };
  // lang — язык хода (chatLang.turnLang): ответ не на нём переводим, чтобы всё в ответе было на одном языке
  const fitted = input.lang ? await require('./fitLang').fitLang(out, input.lang) : out;
  const { hideInner } = require('../innerWords');
  return { ...fitted, reply: hideInner(fitted.reply, input.question, input.lang) };
};

module.exports = { ask, cleanBlocks, clarifyFromText, engineName };
