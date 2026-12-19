const WORD_NUMBERS = [[1, 'одн|один'], [2, 'дв'], [3, 'тр[иеё]'], [4, 'четыр'], [5, 'пят[иь]'], [6, 'шест[иь]'], [7, 'сем[иь]'], [8, 'восьм|восем'],
  [9, 'девят[иь]'], [10, 'десят[иь]'], [12, 'двенадцат'], [14, 'четырнадцат'], [15, 'пятнадцат'], [20, 'двадцат[иь]'], [30, 'тридцат[иь]'], [60, 'шест[иь]десят'], [90, 'девяност']];
const MONTHS = ['янв', 'фев', 'мар', 'апр', 'ма[яй]', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
const UNIT = '(дн|ден|мес|нед|год|лет|час)';

/** Сроки и даты из текста: «в течение трёх месяцев» и «3 мес.» → «3 мес», «12.06.2026» → она же. */
const termsIn = (text) => {
  const found = new Map();
  const low = String(text || '').toLowerCase();
  const add = (n, unit, raw) => n < 1000 && found.set(`${n} ${{ ден: 'дн', лет: 'год' }[unit] || unit}`, raw);
  // Между числом и единицей бывает одно слово: «10 рабочих дней»
  for (const m of low.matchAll(new RegExp(`(\\d+)(?:-\\p{L}+)?\\s+(?:(?:рабоч|календарн|банковск)\\p{L}+\\s+)?${UNIT}\\p{L}*`, 'gu'))) add(Number(m[1]), m[2], m[0]);
  for (const [n, word] of WORD_NUMBERS) {
    for (const m of low.matchAll(new RegExp(`(?<!\\p{L})(?:${word})\\p{L}{0,3}\\s+(?:(?:рабоч|календарн|банковск)\\p{L}+\\s+)?${UNIT}\\p{L}*`, 'gu'))) add(n, m[1], m[0]);
  }
  for (const m of low.matchAll(/(?:в течение|не позднее)\s+(месяц|год|недел)\p{L}*/gu)) add(1, m[1].slice(0, 3), m[0]);
  for (const m of low.matchAll(/\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/g)) found.set(`${Number(m[1])}.${Number(m[2])}.${m[3]}`, m[0]);
  // «1 ноября 2026 года»; без года человек имеет в виду ближайший, поэтому помним и «1.11»
  MONTHS.forEach((month, i) => {
    for (const m of low.matchAll(new RegExp(`(?<!\\d)(\\d{1,2})\\s+${month}\\p{L}*(?:\\s+(\\d{4}))?`, 'gu'))) found.set(`${Number(m[1])}.${i + 1}${m[2] ? `.${m[2]}` : ''}`, m[0]);
  });
  return found;
};

/** Сроки ответа, которых нет ни в нормах, ни в рассказе: их модель придумала. */
const inventedTerms = (answer, material) => {
  const known = termsIn(material);
  return [...termsIn(answer)].filter(([term]) => !known.has(term) && !known.has(term.replace(/\.\d{4}$/, ''))).map(([, raw]) => raw);
};

const sumsIn = (text) => new Map([...String(text || '').matchAll(/(\d[\d\s.,]*)\)?\s*(?:\([^)]*\)\s*)?(?:(тыс|млн|миллион)\p{L}*\.?\s*)?(?:сум(?!м)|so['‘’ʻ`]?m|UZS)/giu)]
  .map((m) => [Math.round(m[2] ? parseFloat(m[1].replace(/\s/g, '').replace(',', '.')) * (/тыс/i.test(m[2]) ? 1e3 : 1e6) : Number(m[1].replace(/\D/g, ''))), m[0].replace(')', '').trim()]));

/** Суммы документа, которых нет в рассказе и нормах. */
const inventedSums = (text, material) => {
  const known = sumsIn(material);
  return [...sumsIn(text)].filter(([sum]) => !known.has(sum)).map(([, raw]) => raw);
};

/** Имена и телефоны, которых человек не называл, — обратно в пустую скобку: модель любит «Иванова Ивана Ивановича». */
const withoutInventedPeople = (text, material) => {
  const digits = material.replace(/\D/g, '');
  const known = material.toLowerCase();
  return text
    // Телефон узнаём по группам 2-3-2-2: суммы делятся по три цифры
    .replace(/(?<!\d)(?<!\d )(?:\+?998[\s-]?)?\(?\d{2}\)?[\s-]?\d{3}[\s-]\d{2}[\s-]\d{2}(?!\d)|\+998\d{9}/g, (phone) => (digits.includes(phone.replace(/\D/g, '')) ? phone : '[телефон]'))
    .replace(/\p{Lu}\p{Ll}+\s+\p{Lu}\p{Ll}+\s+(?:\p{Lu}\p{Ll}+(?:ович|евич|ич|овн|евн)\p{Ll}*|\p{L}+\s+(?:угли|кизи|кызы|ўғли|қизи))(?!\p{L})/gu, (person) => (known.includes(person.split(/\s+/)[0].slice(0, -1).toLowerCase()) ? person : '[ФИО]'));
};

module.exports = { withoutInventedPeople, inventedSums, inventedTerms };
