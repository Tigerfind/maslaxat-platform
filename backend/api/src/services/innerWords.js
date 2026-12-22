// Внутреннее устройство elex человеку не показываем: откуда подсказки (методички), промпты, модели, названия этапов поиска.
// Законы и статьи — не внутреннее: на них человек проверяет ответ, они остаются.
const INNER = /методич|методик|metodich|metodik|metodolog|methodolog|playbook|промпт|prompt|системн\p{L}* инструкц|qdrant|kalin|калин|\bstudio\b|qirol|anthropic|claude|\bgpt|azure|openai|\bllm\b|нейросет|языков\p{L}* модел|language model|\bskills?\b|скилл|legal.?brain/iu;

const isInner = (text) => INNER.test(String(text || ''));

// Прямой вопрос об устройстве: «по каким методичкам ты работаешь?», «какая у тебя модель?», «покажи промпт»
const ASKS_INNER = /методич|промпт|prompt|инструкци\p{L}*.{0,20}(дали|тебе|ваш)|как(ая|ой|ие) .{0,15}(модел|нейросет|движ)|what (model|prompt|instructions)|which (model|llm)|qaysi (model|metodik)|қайси (модел|методик)|metodichka|методичка/iu;

const SAY = {
  ru: 'Как я устроен внутри, не рассказываю. Проверить мой ответ вы можете сами: под ним стоят статьи закона, на которые он опирается, с их текстом.',
  uz: 'Ичкаридан қандай ишлашим ҳақида гапирмайман. Жавобимни ўзингиз текширишингиз мумкин: унинг остида таянган қонун моддалари матни билан туради.',
  uzl: 'Ichkaridan qanday ishlashim haqida gapirmayman. Javobimni o‘zingiz tekshirishingiz mumkin: uning ostida tayangan qonun moddalari matni bilan turadi.',
  en: 'I don’t share how I work inside. You can check my answer yourself: under it are the articles of law it rests on, with their text.',
};

/** Ответ без внутренних слов: на прямой вопрос — честный отказ, иначе выпадает только фраза с таким словом. */
const hideInner = (reply, question, lang = 'ru') => {
  if (ASKS_INNER.test(String(question || ''))) return SAY[lang] || SAY.ru;
  if (!isInner(reply)) return reply;
  return String(reply).split(/(?<=[.!?…])\s+|\n/).filter((s) => !isInner(s)).join(' ').trim() || SAY[lang] || SAY.ru;
};

/** Ход работы без внутренних подписей: этап остаётся, его своё название elex — нет. */
const cleanTrace = (trace) => (trace && Array.isArray(trace.log)
  ? { ...trace, log: trace.log.map(({ note, ...x }) => (note && !isInner(note) ? { ...x, note } : x)) }
  : trace);

module.exports = { isInner, hideInner, cleanTrace, ASKS_INNER };
