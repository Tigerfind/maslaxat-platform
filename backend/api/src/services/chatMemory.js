const logger = require('../config/logger');

// elex читает только 8 последних реплик беседы (system_assistant.LEGAL_ONLY_HISTORY), каждую до 2000 знаков; старше — отрезает молча.
// Поэтому память идёт парой «что уже известно» + 6 последних реплик = 8, а кнопку «Сжать» предлагаем, когда за памятью набралось столько,
// что следующий вопрос вытолкнет из окна самое раннее.
const WINDOW = 8;
const KEEP = 6;
const ROOM = 1990; // elex: AGENT_HISTORY_MAX_CHARS / system_assistant.py:3000 — 2000 знаков на реплику

const HEAD = {
  ru: 'Что уже известно из нашего разговора (сжато по моей просьбе; не переспрашивай это):',
  uz: 'Суҳбатимиздан маълум бўлганлар (менинг илтимосим билан қисқартирилган; буни қайта сўраманг):',
  uzl: 'Suhbatimizdan maʼlum boʻlganlar (mening iltimosim bilan qisqartirilgan; buni qayta soʻramang):',
  en: 'What is already known from our conversation (condensed at my request; do not ask about it again):',
};
const ACK = { ru: 'Понял, это учитываю.', uz: 'Тушундим, буни ҳисобга оламан.', uzl: 'Tushundim, buni hisobga olaman.', en: 'Understood, I will take this into account.' };
const LANGS = { ru: 'русском', uz: 'узбекском (кириллица)', uzl: 'узбекском (латиница)', en: 'английском' };
const ALSO = { ru: 'Также упоминались', uz: 'Шунингдек тилга олинган', uzl: 'Shuningdek tilga olingan', en: 'Also mentioned' };

const turn = (m) => ({ role: m.isUser ? 'user' : 'assistant', content: m.text });
const after = (memory, messages) => (memory?.upTo ? messages.filter((m) => new Date(m.createdAt) > new Date(memory.upTo)) : messages);
const fromUser = (list) => list.slice(Math.max(0, list.findIndex((m) => m.role === 'user')));

/** Прошлые реплики для ИИ: без памяти — 20 последних (как раньше), с памятью — память парой и 6 последних после неё. about — пара «обо мне» (services/userMemory), она занимает место двух реплик. */
const historyFor = (conversation, messages, about = []) => {
  const memory = conversation?.memory;
  const rest = after(memory, messages).map(turn);
  if (!memory?.text) return [...about, ...fromUser(rest.slice(about.length ? -KEEP : -20))];
  const lang = HEAD[memory.lang] ? memory.lang : 'ru';
  return [...about, { role: 'user', content: `${HEAD[lang]}\n${memory.text}` }, { role: 'assistant', content: ACK[lang] }, ...fromUser(rest.slice(about.length - KEEP))];
};

/** Сколько реплик за памятью и пора ли предложить сжатие. */
const pressure = (conversation, messages, about = []) => {
  const n = after(conversation?.memory, messages).length;
  return { since: n, full: n >= (conversation?.memory?.text ? KEEP : WINDOW) - about.length };
};

// Числа (суммы, даты, номера статей) и имена из слов человека, которых нет в сжатом тексте, — дописываем строкой: молча ничего не теряем
const missing = (summary, messages) => {
  const user = messages.filter((m) => m.isUser).map((m) => m.text).join('\n');
  const flat = summary.replace(/[\s\u00a0]/g, '').toLowerCase();
  const nums = [...new Set(user.match(/\d[\d\s.,/:-]*\d|\d+/g) || [])].map((x) => x.trim()).filter((x) => x.replace(/\D/g, '').length >= 2);
  // имя — слово с заглавной не в начале предложения
  const names = [...new Set((user.match(/(?<![.!?\n]\s*|^)(?<=\s)[A-ZА-ЯЁЎҚҒҲ][\p{L}'ʻ‘’-]{2,}/gu) || []))];
  return [...nums, ...names].filter((x) => !flat.includes(x.replace(/[\s\u00a0]/g, '').toLowerCase()));
};

/** Сжать беседу: память пишет модель (Claude или Studio — как перевод), проверяем, что числа и имена не потерялись. */
const compact = async (conversation, messages, lang, chat = require('./legalAi').plainChat) => {
  const transcript = [
    ...(conversation.memory?.text ? [`Прежняя память:\n${conversation.memory.text}`] : []),
    ...after(conversation.memory, messages).map((m) => `${m.isUser ? 'Человек' : 'Юрист'}: ${String(m.text).slice(0, 4000)}`),
  ].join('\n\n');
  const text = String(await chat({
    system: `Сожми переписку человека с юристом в память для продолжения разговора. Сохрани всё, что понадобится дальше: факты, имена, даты, суммы, `
      + 'адреса, документы (приложенные и составленные), статьи закона, на которые ссылались, ответы человека на уточняющие вопросы, принятые решения '
      + `и открытые вопросы. Ничего не придумывай, советов не давай. Короткие строки списком, начинай каждую с «- ». Пиши на ${LANGS[lang] || LANGS.ru} языке, `
      + 'имена, названия и цитаты оставь как в переписке. Не больше 1300 знаков.',
    messages: [{ role: 'user', content: transcript }],
    maxTokens: 1200,
  })).trim();
  if (!text) throw new Error('empty summary');
  // elex читает реплику до 2000 знаков, остальное отрезает молча: память с подписью обязана влезть целиком
  const room = ROOM - (HEAD[lang] || HEAD.ru).length - 1;
  let short = text;
  if (short.length > room - 200) {
    short = String(await chat({
      system: `Сократи память до ${room - 400} знаков: убери повторы и пояснения, имена, числа, даты, суммы и статьи оставь все. Тот же язык, строки с «- ».`,
      messages: [{ role: 'user', content: text }],
      maxTokens: 900,
    }).catch(() => text)).trim() || text;
  }
  const lost = missing(short, after(conversation.memory, messages));
  if (lost.length) logger.info('Chat memory: kept mentions the summary dropped', { count: lost.length });
  // потерянное моделью — первой строкой: при обрезке уходит хвост сводки, а не то, что мы дописали сами
  const lines = [...(lost.length ? [`- ${ALSO[lang] || ALSO.ru}: ${lost.join(', ')}`] : []), ...short.split('\n')];
  while (lines.join('\n').length > room && lines.length > 1) lines.pop();
  const last = messages[messages.length - 1];
  return {
    text: lines.join('\n').slice(0, room),
    upTo: last ? new Date(last.createdAt).toISOString() : new Date().toISOString(),
    n: (conversation.memory?.n || 0) + after(conversation.memory, messages).length,
    lang,
    at: new Date().toISOString(),
  };
};

module.exports = { ROOM, HEAD, WINDOW, KEEP, historyFor, pressure, compact, missing };
