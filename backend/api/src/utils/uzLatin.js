// Узбекская кириллица → латиница. Копия frontend/src/utils/uzLatin.js (сайт — ES-модули, сервер — CommonJS); совпадение проверяет tests/server-lang.test.js
// shortcut: русские заимствования идут по общим правилам («сентябрь» → «sentyabr»), завести свой перевод, когда латиницу вычитает носитель
const MAP = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ч: 'ch', ш: 'sh', щ: 'sh', ъ: 'ʼ', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ў: 'oʻ', қ: 'q', ғ: 'gʻ', ҳ: 'h',
  '’': 'ʼ', // один вид апострофа во всём латинском тексте (AI’га → AIʼga)
};
const VOWELS = 'аеёиоуэюяўыъь';
const isLetter = (ch) => Boolean(ch) && /[а-яёўқғҳ]/i.test(ch);

const toLatin = (text) => {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const low = ch.toLowerCase();
    const prev = (text[i - 1] || '').toLowerCase();
    const afterVowel = !isLetter(prev) || VOWELS.includes(prev);
    let lat = MAP[low];
    if (low === 'е') lat = afterVowel ? 'ye' : 'e';
    if (low === 'ц') lat = isLetter(prev) && VOWELS.includes(prev) ? 'ts' : 's';
    if (lat === undefined) { out += ch; continue; }
    if (ch !== low && lat) {
      const next = text[i + 1];
      const allCaps = isLetter(next) ? next !== next.toLowerCase() : isLetter(text[i - 1]) && text[i - 1] !== prev;
      lat = allCaps ? lat.toUpperCase() : lat[0].toUpperCase() + lat.slice(1);
    }
    out += lat;
  }
  return out;
};

module.exports = { toLatin };
