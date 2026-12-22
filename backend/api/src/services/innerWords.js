// Внутреннее устройство elex человеку не показываем: откуда подсказки (методички), промпты, модели, названия этапов поиска.
// Законы и статьи — не внутреннее: на них человек проверяет ответ, они остаются.
// Широкий набор — для подписей хода работы (там обычных фраз нет); для текста ответа — узкий: «studio apartment»,
// «insufficient skills», «a prompt reply» — обычная речь юриста, такую фразу выбрасывать нельзя
const TRACE = /методич|методик|metodich|metodik|metodolog|methodolog|playbook|промпт|system prompt|системн\p{L}* инструкц|qdrant|(?<!\p{L})(?:kalin|калин)(?!\p{L})|\bstudio\b|qirol|anthropic|claude|\bgpt|azure|openai|\bllm\b|нейросет|языков\p{L}* модел|language model|\bskills?\b|скилл|legal.?brain/iu;
const INNER = /методич|metodich|methodolog|metodolog|playbook|промпт|system prompt|системн\p{L}* инструкц|qdrant|qirol|anthropic|claude|\bgpt-?\d|openai|\bllm\b|нейросет|языков\p{L}* модел|language model|скилл|legal.?brain/iu;

const isInner = (text) => INNER.test(String(text || ''));

// Прямой вопрос об устройстве: «по каким методичкам ты работаешь?», «какая у тебя модель?», «покажи промпт»
const YOU = '.{0,30}(?:ты|вы|тебя|тебе|вас|вам|you|your|sen|siz|сен|сиз)(?!\\p{L})';
const ASKS_INNER = new RegExp([
  'методич', 'metodichk', 'методичк', 'промпт', 'system prompt',
  `инструкци\\p{L}*.{0,20}(?:дали|тебе|ваш)`,
  `как(?:ая|ой|ие|ую) .{0,15}(?:модел|нейросет|движ)${YOU}`, `(?:what|which) (?:model|llm|prompts?|instructions)${YOU}`,
  `(?:qaysi|қайси) (?:model|модел)${YOU}`,
].join('|'), 'iu'); // вопрос именно об elex: «what model» о машине сюда не попадает

const SAY = {
  ru: 'Как я устроен внутри, не рассказываю. Проверить мой ответ вы можете сами: под ним стоят статьи закона, на которые он опирается, с их текстом.',
  uz: 'Ичкаридан қандай ишлашим ҳақида гапирмайман. Жавобимни ўзингиз текширишингиз мумкин: унинг остида таянган қонун моддалари матни билан туради.',
  uzl: 'Ichkaridan qanday ishlashim haqida gapirmayman. Javobimni o‘zingiz tekshirishingiz mumkin: uning ostida tayangan qonun moddalari matni bilan turadi.',
  en: 'I don’t share how I work inside. You can check my answer yourself: under it are the articles of law it rests on, with their text.',
};

/** Текст без фраз с внутренними словами. По строкам: разметка (абзацы, списки) остаётся, выпадает только сама фраза. */
const withoutInner = (text) => (!isInner(text) ? text : String(text).split('\n')
  .map((line) => (isInner(line) ? line.split(/(?<=[.!?…])\s+/).filter((s) => !isInner(s)).join(' ') : line))
  .filter((line) => !/^\s*(?:\d+[.)]|[-*•])\s*$/.test(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim());

/** Ответ без внутренних слов: на прямой вопрос — честный отказ, иначе выпадает только фраза с таким словом. */
const hideInner = (reply, question, lang = 'ru') => (ASKS_INNER.test(String(question || '')) ? SAY[lang] || SAY.ru : withoutInner(reply) || SAY[lang] || SAY.ru);

/** Ход работы без внутренних подписей: этап остаётся, его своё название elex — нет. */
const cleanTrace = (trace) => (trace && Array.isArray(trace.log)
  ? { ...trace, log: trace.log.map(({ note, ...x }) => (note && !TRACE.test(note) ? { ...x, note } : x)) }
  : trace);

module.exports = { isInner, withoutInner, hideInner, cleanTrace, ASKS_INNER };
