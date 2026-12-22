const { AiUnavailableError } = require('../legalAi');
const logger = require('../../config/logger');

/**
 * Elex — юридический ИИ за AI Gate (модель elex). ELEX_URL — адрес шлюза с /v1, ELEX_KEY — ключ, в котором выбрана elex;
 * оба только на сервере. Черновик идёт на экран по мере готовности, сверенный ответ приходит одним кадром и его заменяет.
 */
const QUESTION_CHARS = 30000; // больше Elex не принимает
// Кто читает ответ: elex строит ответ под читателя (юристу — норма дословно, клиенту — шаги). Админ и прочие — без поля, как раньше
const READER = { lawyer: 'lawyer', client: 'citizen', guest: 'citizen' };
// язык хода в кодах elex; elex пока поле не читает и решает язык сам (assistant_canon.answer_language) — поле на будущее, вреда нет
const LANG = { ru: 'ru', uz: 'uz_cyrl', uzl: 'uz', en: 'en' };
const WAIT_MS = 150000;

// Статус шлюза пишем в лог: 401/403 — ключ, 404 — адрес или модель, 429 — лимит ключа. Вопросы и ключ не пишем.
const failed = (reason, status) => {
  logger.error('Elex error', { reason, status });
  return status === 429 ? new AiUnavailableError('ИИ сейчас занят другими вопросами. Попробуйте через минуту.') : new AiUnavailableError();
};

// Elex словами говорит, что делает сейчас («Ищу нормы в ТК: …»): по первому слову понятно, какой это из наших этапов
const stageOf = (note) => (/^Сверяю ответ/.test(note) ? 'check'
  : /^(Пишу|Собираю|Оформляю|Сравниваю|Составляю|Готовлю)/.test(note) ? 'write'
    : /^Разбираю вопрос/.test(note) ? 'read' : 'search');

const read = async (response, onStage) => {
  const decoder = new TextDecoder();
  let tail = '';
  let answer = null;
  let stage = 'read';
  let understood;
  for await (const chunk of response.body) {
    const lines = (tail + decoder.decode(chunk, { stream: true })).split('\n');
    tail = lines.pop();
    for (const line of lines) {
      if (line.startsWith('data:') && !line.includes('[DONE]')) {
        const frame = JSON.parse(line.slice(5));
        if (frame.error) throw failed(frame.error.code);
        // свою подпись этапа elex пишет по-русски и с внутренними названиями («Сверяю с методичкой: …»): наружу идёт только наш этап,
        // экран подписывает его сам на языке хода
        if (frame.elex?.phase) onStage(stage = stageOf(frame.elex.phase), {});
        // «пишу документ»: после этого кадра черновик — только текст документа, экран открывает лист сразу
        if (frame.elex?.document_start) onStage('search', { doc: { kind: String(frame.elex.document_start.kind || '').slice(0, 40), label: String(frame.elex.document_start.label || '').slice(0, 80) } });
        // как Elex понял вопрос: этап работы при этом прежний; строка нужна и в готовом ответе, чтобы не пропала из-под глаз
        if (typeof frame.elex?.understood === 'string' && frame.elex.understood.trim()) { understood = frame.elex.understood.trim().slice(0, 400); onStage(stage, { understood }); }
        if (frame.elex?.draft) onStage('write', { delta: frame.elex.draft });
        if (frame.elex?.message) answer = frame.elex;
      }
    }
  }
  return answer && { ...answer, understood };
};

const ask = async (input) => {
  const { question, history = [], files = [], caseBlocks = [], onStage = () => {}, signal, role, lang } = input;
  // shortcut: Elex читает только текст до 30 000 знаков; файлы, дела и длинные вопросы ведёт нынешний движок, пока Elex не примет документы
  if (files.length || caseBlocks.length || question.length > QUESTION_CHARS) return { engine: 'current', ...await require('./current').ask(input) };
  const { ELEX_URL, ELEX_KEY } = process.env;
  if (!ELEX_URL || !ELEX_KEY) throw failed('ELEX_URL or ELEX_KEY is not set');

  let answer;
  try {
    const response = await fetch(`${ELEX_URL.trim().replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ELEX_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'elex', stream: true, messages: [...history, { role: 'user', content: question }], ...((READER[role] || LANG[lang]) && { elex: { ...(READER[role] && { reader: READER[role] }), ...(LANG[lang] && { lang: LANG[lang] }) } }) }),
      signal: AbortSignal.any([AbortSignal.timeout(WAIT_MS), ...(signal ? [signal] : [])]),
    });
    if (!response.ok) throw failed('http', response.status);
    answer = await read(response, onStage);
  } catch (err) {
    if (signal?.aborted) throw new AiUnavailableError(); // человек остановил сам — не сбой, в лог не пишем
    throw err instanceof AiUnavailableError ? err : failed(err.message);
  }
  if (!answer) throw failed('stream ended without an answer');
  return {
    reply: answer.message,
    category: null,
    sources: (answer.sources || []).map((s) => ({ ref: s.ref, title: s.title, text: s.excerpt, url: s.url, active: s.status !== 'repealed', translated: s.translated === true })),
    // ячейки ответа Elex отдаёт полями (blocks); уточнение и документ лежат рядом — проверяет всё cleanBlocks
    ...(answer.blocks || answer.clarify || answer.document || answer.next || answer.understood || answer.offer ? { blocks: { understood: answer.understood, ...(answer.blocks && typeof answer.blocks === 'object' ? answer.blocks : {}), clarify: answer.clarify, document: answer.document, next: answer.next, offer: answer.offer } } : {}),
  };
};

module.exports = { ask };
