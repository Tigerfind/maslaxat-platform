// Имя встаёт в падеж, которого требует слово перед пустым местом: «заказчику ____» → «Азизе Каримовой».
// shortcut: правила, а не словарь. Точно склоняются имена, где порядок и пол видны: фамилия на -ов/-ев/-ин/-ский, отчество
// или «угли/кизи». Два слова без этих примет: склоняем только при имени на -а/-я; «Гулнор Ким» и латиница остаются как введены.
const ROLE = /^(?:заказчик|исполнител|клиент|доверител|адвокат|юрист|гражданин|представител|покупател|продавц|арендатор|арендодател|работник|работодател|за[её]мщик|займодавц|истц|ответчик|должник|кредитор|наследник|директор)(у|ю|а|я|ом|ем)$/;
const ROLE_F = /^(?:гражданк|госпож)(е|и|ой|ей)$/;
const CASE = { у: 1, ю: 1, е: 1, а: 0, я: 0, и: 0, ом: 2, ем: 2, ой: 2, ей: 2 }; // 0 родительный, 1 дательный, 2 творительный
const PREPOSITION = { от: 0, у: 0, для: 0, имени: 0, пользу: 0, к: 1 };

/** Падеж по слову, стоящему вплотную перед пустым местом; после знака препинания имя остаётся в именительном. */
const caseBefore = (text) => {
  const word = (String(text).match(/([а-яё]+)[ \u00a0]+$/i) || [])[1]?.toLowerCase();
  if (!word) return null;
  const role = word.match(ROLE) || word.match(ROLE_F);
  return role ? CASE[role[1]] : PREPOSITION[word] ?? null;
};

const SURNAME = /(?:[оеё]в|[иы]н)а?$/;
const STRONG = /[оеё]ва?$|[сц]к(?:ий|ая)$/; // -ин бывает и у имён (Мадина, Шамсиддин): без отчества фамилией не считаем
const PATRONYMIC = /(?:ич|[вч]на)$/;
const SON = /^(?:угли|ўғли|оглы|огли|углы)$/i;
const DAUGHTER = /^(?:кизи|қизи|кызы|гизи)$/i;
const MALE_A = /^(?:Никита|Илья|Мустафа|Муса|Иса|Лука|Фома|Кузьма|Савва|Данила)$|улла$/; // мужские имена на -а/-я
const NOUN = /[бвгджзклмнпрстфхцчшщйь]$/;
const swap = (word, forms, k) => word.slice(0, -1) + forms[k];
const firstName = (word, female, k) => {
  if (/ия$/.test(word)) return swap(word, ['и', 'и', 'ей'], k);
  if (/а$/.test(word)) return swap(word, [/[гкхжчшщ]а$/.test(word) ? 'и' : 'ы', 'е', /[жчшщц]а$/.test(word) ? 'ей' : 'ой'], k);
  if (/я$/.test(word)) return swap(word, ['и', 'е', 'ей'], k);
  if (female) return word; // Гулнор, Дилноз не склоняются
  if (/[йь]$/.test(word)) return swap(word, ['я', 'ю', 'ем'], k);
  return NOUN.test(word) ? word + ['а', 'у', 'ом'][k] : word;
};
const lastName = (word, female, k) => {
  if (/[сц]кая$/.test(word)) return female ? `${word.slice(0, -2)}ой` : word;
  if (/[сц]кий$/.test(word)) return female ? word : word.slice(0, -2) + ['ого', 'ому', 'им'][k];
  if (SURNAME.test(word)) {
    if (female !== /а$/.test(word)) return word; // «Каримова … угли»: приметы спорят, не трогаем
    return female ? swap(word, ['ой', 'ой', 'ой'], k) : word + ['а', 'у', 'ым'][k];
  }
  // Ким, Цой, Юсуф у мужчины склоняются как существительное; у женщины, на гласную (Умарзода, Низами) и на -их/-ых — нет
  return female || /[ыи]х$/.test(word) || !NOUN.test(word) ? word : firstName(word, false, k);
};

const decline = (value, k) => {
  let words = String(value).split(' ');
  if (k == null || words.length < 2 || words.length > 4) return value;
  // «Каримов Рустам Бахтияр угли»: фамилия, имя; имя отца с «угли/кизи» по-русски не склоняется
  let tail = [];
  let female = null;
  if (words.length === 4) {
    if (!SON.test(words[3]) && !DAUGHTER.test(words[3])) return value;
    female = DAUGHTER.test(words[3]);
    tail = words.slice(2); words = words.slice(0, 2);
    if (SURNAME.test(words[0]) && female !== /а$/.test(words[0])) return value; // «Каримова … угли»: приметы спорят
  }
  if (!words.every((w) => /^[А-ЯЁЎҚҒҲ][а-яёўқғҳ]+$/.test(w))) return value;
  const patronymic = tail.length ? -1 : words.findIndex((w, i) => i > 0 && PATRONYMIC.test(w));
  let surname = -1;
  if (tail.length) surname = 0;
  else if (words.length === 3) {
    if (patronymic < 1) return value;
    surname = patronymic === 2 ? 0 : 2;
    female = /а$/.test(words[patronymic]);
  } else if (patronymic > 0) female = /а$/.test(words[patronymic]);
  else {
    const strong = words.flatMap((w, i) => (STRONG.test(w) && w.length > 3 ? [i] : []));
    if (strong.length === 1) { [surname] = strong; female = /а[я]?$/.test(words[surname]); } else if (strong.length) return value;
    else {
      // Примет фамилии нет: имя узнаём по -а/-я (Нина Ким, Мустафа Юсуф); два слова на согласную могут быть и женщиной
      const soft = words.flatMap((w, i) => (/[ая]$/.test(w) && !/зода$/.test(w) ? [i] : []));
      if (soft.length !== 1) return value;
      surname = 1 - soft[0];
      female = !MALE_A.test(words[soft[0]]);
    }
  }
  return [...words.map((w, i) => {
    if (i === surname) return lastName(w, female, k);
    if (i === patronymic) return female ? swap(w, ['ы', 'е', 'ой'], k) : w + ['а', 'у', 'ем'][k];
    return firstName(w, female, k);
  }), ...tail].join(' ');
};

/** Значение пустого места с учётом текста перед ним. */
const inCase = (value, before) => decline(value, caseBefore(before));

module.exports = { caseBefore, decline, inCase };
