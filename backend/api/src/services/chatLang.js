// Язык хода разговора: всё в одном ответе (текст, ход работы, вопросы, подсказки) идёт на языке последнего сообщения человека.
// Коды как у экрана: ru, uz (узбекский кириллицей), uzl (латиницей), en.
// Слабое сообщение (имя, название, число, «ok», нажатый вариант) язык не меняет — остаётся язык прошлого хода.

const EN = new Set(('what how why when where who whom whose which is are am was were be been do does did done can could should would will shall must may '
  + 'i im i\'m my me mine you your yours we our they their them he she his her it its this that these those there here the a an to of in on at for '
  + 'with without about from into and or but not no yes please mean meant get got back want wanted need needs have has had tell explain help if then '
  + 'than so just also only still again ok okay thanks thank sorry hello hi dear sir madam deposit landlord tenant employer employee boss fired '
  + 'contract court money pay paid salary rent lease job work company divorce child debt lawyer law right rights').split(' '));
const EN_WEAK = new Set(['ok', 'okay', 'yes', 'no', 'thanks', 'thank', 'hi', 'hello', 'sorry', 'please']); // одних их мало, чтобы сменить язык
const UZL = new Set(('nima nimaga nega qanday qanaqa qancha qachon qayer qayerda qaysi kim kimga uchun kerak kerakmi emas bilan va yoki ham lekin '
  + 'agar men meni menga mening sen siz sizga sizning biz u bu shu ana mana bor yoq yo\'q ha yaxshi rahmat iltimos mumkin mumkinmi haqida '
  + 'qilish qilay qilsam qildi qilib qiling bo\'ladi bo\'lsa boladi bolsa ish ishdan pul uy sud shartnoma qonun ariza da ga ni '
  + 'tushunmadim tushuntiring tushuntir nimani aytdingiz aytmoqchisiz').split(' '));
const UZL_END = /^[a-z']{3,}(ning|dagi|dan|larni|lari|lar|ga|ni|imni|ingiz|yapman|yapti|moqchi|madim|madi|maydi|dimi|ganman|gan|ishdi|sizmi|mi)$/;
const RU = new Set(('и в во не на я мне меня мой моя моё мои он она оно они его её ее их это этот эта что чтобы как а но да нет по с со у к ко '
  + 'из за от до для если ли же бы вы вас вам ваш ты тебя тебе есть был была были будет можно нужно надо почему когда где кто какой какая какие '
  + 'сколько чем о об при после перед тоже ещё еще уже только очень так там тут здесь имел имели виду значит объясни поясни скажи спасибо '
  + 'хорошо ок ладно понял поняла через нужен нужна оформить подать').split(' '));
const RU_WEAK = new Set(['да', 'нет', 'ок', 'спасибо', 'хорошо', 'ладно', 'понял', 'поняла']);
const UZC = /[ўқғҳ]/i;
const UZC_WORDS = new Set(('нима нимага нега қандай кандай қанча канча қачон качон қаерда каерда ким учун керак кераккми эмас билан ва ёки ҳам хам '
  + 'лекин агар мен мени менга менинг сиз сизга биз бу шу бор йўқ йук ҳа ха яхши рахмат раҳмат илтимос мумкин ҳақида хакида '
  + 'қилиш килиш қилай килай бўлади булади бўлса булса иш ишдан пул уй суд шартнома қонун конун ариза тушунмадим тушунтиринг').split(' '));

// Просьба ответить на другом языке выполняется, даже если сама написана на прежнем
const ASKED = [
  ['en', /(?:\b(?:in|into)\s+english\b|(?:на|по)[\s-]*англ|ingliz(?:cha| tilida)|инглиз(?:ча| тилида))/i],
  ['ru', /(?:\b(?:in|into)\s+russian\b|на\s+русском|по[\s-]*русски|ruscha|rus tilida|русча|рус тилида)/i],
  ['uzl', /(?<![\p{L}])(?:lotin|латин|лотин)/iu], // целым словом: «Эслатинг» — не просьба
  ['uz', /(?:кирилл|kirill|krill|ўзбекча|узбекча|ўзбек тилида|узбек тилида)/i], // просьба по-узбекски кириллицей — и ответ кириллицей
  ['uzl', /(?:\b(?:in|into)\s+uzbek\b|(?:на|по)[\s-]*узбек|o['ʻ‘’`]?zbekcha|o['ʻ‘’`]?zbek tilida)/i],
];

// «Salom, qalaysan», «Сен кимсан» — речь, хотя слов мало; одно «салом» или «раҳмат» говорят на любом языке, оно язык не меняет
const TALK = [
  ['uzl', /(?<![\p{L}'])(?:(?:qale|qalay|qaley|qanday)(?:san|siz)|kim(?:san|siz)|yaxshimi(?:san|siz)|zo['ʻ‘’`]?rmi(?:san|siz)|(?:odam|robot|bot|advokat|yurist)mi(?:san|siz))(?!\p{L})/iu],
  ['uz', /(?<!\p{L})(?:[қк](?:але|алай|алей|андай)(?:сан|сиз)|ким(?:сан|сиз)|яхшими(?:сан|сиз)|зўрми(?:сан|сиз)|(?:одам|робот|бот|адвокат|юрист)ми(?:сан|сиз))(?!\p{L})/iu],
];

const wordsOf = (text) => String(text || '').toLowerCase().replace(/[ʻ‘’`]/g, "'").replace(/«[^»]*»|"[^"]*"/g, ' ') // цитаты закона и названия в кавычках — не язык человека
  .match(/[a-z']+|[а-яёўқғҳ]+/g) || [];

/** Язык одного сообщения или null, если сигнала мало (имя, число, «ok», «IT Park»). */
const speechLang = (text) => {
  const asked = ASKED.find(([, re]) => re.test(text || ''));
  if (asked) return asked[0];
  const talk = String(text || '').length <= 60 && TALK.find(([, re]) => re.test(text));
  if (talk) return talk[0];
  const words = wordsOf(text);
  const score = { en: 0, uzl: 0, ru: 0, uz: 0 };
  let strong = { en: 0, uzl: 0, ru: 0, uz: 0 };
  for (const w of words) {
    if (/^[a-z']+$/.test(w)) {
      if (w.includes("'") && /^(?:.*[og]'|.*'(?:[a-z]))/.test(w) && !/^(i'm|don't|can't|it's|that's|what's|didn't|doesn't|won't|isn't|aren't|you're|i've|i'll)$/.test(w)) { score.uzl += 1; strong.uzl += 1; continue; }
      if (EN.has(w)) { score.en += 1; if (!EN_WEAK.has(w)) strong.en += 1; }
      if (UZL.has(w) || UZL_END.test(w)) { score.uzl += 1; strong.uzl += 1; }
    } else {
      if (UZC.test(w) || UZC_WORDS.has(w)) { score.uz += 1; strong.uz += 1; } else if (RU.has(w)) { score.ru += 1; if (!RU_WEAK.has(w)) strong.ru += 1; }
    }
  }
  const [best, n] = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
  const second = Object.entries(score).sort((a, b) => b[1] - a[1])[1][1];
  // уверенно: два сигнальных слова и перевес; узбекская буква ў қ ғ ҳ или o'/g' — уже знак
  if (n >= 2 && n > second && strong[best] >= 1) return best;
  if (best === 'uz' && strong.uz >= 1 && words.some((w) => UZC.test(w)) && n > second) return 'uz';
  // кириллица со строчной буквы — речь, а не имя: «Работодатель ООО «…» не платит зарплату»
  const lower = (String(text || '').replace(/«[^»]*»/g, ' ').match(/(?:^|[^\p{L}])[а-яёўқғҳ]{2,}/gu) || []).length;
  if (lower >= 2 && score.en + score.uzl === 0) return score.uz > score.ru || words.some((w) => UZC.test(w)) ? 'uz' : 'ru'; // «суд», «иш» есть в обоих языках
  return null;
};

/** Язык хода: просьба или уверенный язык сообщения; иначе прежний; в начале разговора — язык интерфейса. */
const turnLang = ({ text, prev, ui, picked }) => {
  const start = ['ru', 'uz', 'uzl', 'en'].includes(prev) ? prev : (['ru', 'uz', 'uzl', 'en'].includes(ui) ? ui : 'ru');
  if (picked) return start;
  return speechLang(text) || start;
};

/** Язык готового текста (ответа ИИ) — для проверки, совпал ли он с языком хода. */
const textLang = (text) => {
  const words = wordsOf(String(text || '').replace(/\b(?:ст|п|ч)\.\s*\d[\d.]*[^\n,;)]*/gi, ' '));
  const count = (test) => words.filter(test).length;
  const n = { en: count((w) => EN.has(w)), uzl: count((w) => UZL.has(w) || UZL_END.test(w) || /[og]'/.test(w)), ru: count((w) => RU.has(w)), uz: count((w) => UZC.test(w) || UZC_WORDS.has(w)) };
  const [best, hits] = Object.entries(n).sort((a, b) => b[1] - a[1])[0];
  return hits >= 3 ? best : null;
};

module.exports = { speechLang, turnLang, textLang };
