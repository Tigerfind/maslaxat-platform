const { AiUnavailableError } = require('../legalAi');
const logger = require('../../config/logger');

/**
 * Elex — юридический ИИ за AI Gate (модель elex). ELEX_URL — адрес шлюза с /v1, ELEX_KEY — ключ, в котором выбрана elex;
 * оба только на сервере. Черновик идёт на экран по мере готовности, сверенный ответ приходит одним кадром и его заменяет.
 */
const QUESTION_CHARS = 30000; // больше Elex не принимает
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
  for await (const chunk of response.body) {
    const lines = (tail + decoder.decode(chunk, { stream: true })).split('\n');
    tail = lines.pop();
    for (const line of lines) {
      if (line.startsWith('data:') && !line.includes('[DONE]')) {
        const frame = JSON.parse(line.slice(5));
        if (frame.error) throw failed(frame.error.code);
        if (frame.elex?.phase) onStage(stageOf(frame.elex.phase), { note: String(frame.elex.phase).slice(0, 120) });
        // «пишу документ»: после этого кадра черновик — только текст документа, экран открывает лист сразу
        if (frame.elex?.document_start) onStage('search', { doc: { kind: String(frame.elex.document_start.kind || '').slice(0, 40), label: String(frame.elex.document_start.label || '').slice(0, 80) } });
        if (frame.elex?.draft) onStage('write', { delta: frame.elex.draft });
        if (frame.elex?.message) answer = frame.elex;
      }
    }
  }
  return answer;
};

const ask = async (input) => {
  const { question, history = [], files = [], caseBlocks = [], onStage = () => {} } = input;
  // shortcut: Elex читает только текст до 30 000 знаков; файлы, дела и длинные вопросы ведёт нынешний движок, пока Elex не примет документы
  if (files.length || caseBlocks.length || question.length > QUESTION_CHARS) return { engine: 'current', ...await require('./current').ask(input) };
  const { ELEX_URL, ELEX_KEY } = process.env;
  if (!ELEX_URL || !ELEX_KEY) throw failed('ELEX_URL or ELEX_KEY is not set');

  let answer;
  try {
    const response = await fetch(`${ELEX_URL.trim().replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ELEX_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'elex', stream: true, messages: [...history, { role: 'user', content: question }] }),
      signal: AbortSignal.timeout(WAIT_MS),
    });
    if (!response.ok) throw failed('http', response.status);
    answer = await read(response, onStage);
  } catch (err) {
    throw err instanceof AiUnavailableError ? err : failed(err.message);
  }
  if (!answer) throw failed('stream ended without an answer');
  return {
    reply: answer.message,
    category: null,
    sources: (answer.sources || []).map((s) => ({ ref: s.ref, title: s.title, text: s.excerpt, url: s.url, active: s.status !== 'repealed' })),
    // ячейки ответа Elex отдаёт полями (blocks); уточнение и документ лежат рядом — проверяет всё cleanBlocks
    ...(answer.blocks || answer.clarify || answer.document ? { blocks: { ...(answer.blocks && typeof answer.blocks === 'object' ? answer.blocks : {}), clarify: answer.clarify, document: answer.document } } : {}),
  };
};

module.exports = { ask };
