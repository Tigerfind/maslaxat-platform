/**
 * Сроки обжалования решения суда (порт Farmonix procedural_deadlines): апелляция, вступление в силу, кассация
 * по ГПК, ЭПК и КоАС, с переносом с нерабочего дня на следующий рабочий. Чистые функции над датами.
 *
 * Цифры RULES сверены 08.08.2026 по gov.uz (advice/611) в PraeLegal и для нас заново не проверялись; источники расходятся
 * (кассация по ГПК: 6 месяцев по gov.uz, «год» на advice.uz). Поэтому ответ всегда несёт просьбу сверить срок на lex.uz.
 * Переходящие праздники (хайиты) задаются PROC_HOLIDAYS_EXTRA="YYYY-MM-DD,YYYY-MM-DD".
 */
const VERIFIED_ON = '2026-08-08';
const DAY = 86400000;

// Те же цифры словами стоят в текстах calc.seoText_* (frontend/src/i18n/translations.js): меняете здесь — поправьте там
const RULES = {
  civil: { appeal: { days: 20 }, cassation: { months: 6 } },
  economic: { appeal: { months: 1 }, special: { days: 10 }, cassation: { months: 1 } },
  admin: { appeal: { days: 20 }, cassation: { months: 1 } },
};
const HOLIDAYS = ['01-01', '03-08', '03-21', '05-09', '09-01', '10-01', '12-08'];

// Даты — полночь UTC: календарная арифметика не зависит от пояса сервера
const parse = (value) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  const date = m && new Date(Date.UTC(m[1], m[2] - 1, m[3]));
  return date && date.toISOString().slice(0, 10) === m[0] ? date : null;
};
const iso = (date) => date.toISOString().slice(0, 10);
const todayTashkent = (now = new Date()) => parse(new Date(now.getTime() + 5 * 3600000).toISOString().slice(0, 10));

const working = (date) => {
  const extra = (process.env.PROC_HOLIDAYS_EXTRA || '').split(',').map((s) => s.trim());
  return date.getUTCDay() % 6 !== 0 && !HOLIDAYS.includes(iso(date).slice(5)) && !extra.includes(iso(date));
};
const nextWorking = (date) => {
  let d = date;
  for (let i = 0; i < 400 && !working(d); i += 1) d = new Date(d.getTime() + DAY);
  return d;
};
// 31 января + 1 месяц = последний день февраля
const addTerm = (date, { days, months }) => {
  if (days) return new Date(date.getTime() + days * DAY);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, Math.min(date.getUTCDate(), last)));
};

/** court: civil | economic | admin; decision, ruling — 'YYYY-MM-DD'; special — решение о мерах правового воздействия (ЭПК). */
const appealTerms = ({ court, decision, ruling, special }, now = new Date()) => {
  const rules = RULES[court];
  const decided = parse(decision);
  const ruled = ruling ? parse(ruling) : null;
  if (!rules) throw Object.assign(new Error('Выберите вид дела'), { status: 400 });
  if (!decided) throw Object.assign(new Error('Укажите дату решения'), { status: 400 });
  if (ruling && (!ruled || ruled < decided)) throw Object.assign(new Error('Дата апелляционного постановления не может быть раньше решения'), { status: 400 });

  const today = todayTashkent(now);
  const step = (from, term) => {
    const raw = addTerm(from, term);
    const date = nextWorking(raw);
    return { date: iso(date), movedFrom: date > raw ? iso(raw) : null, daysLeft: Math.round((date - today) / DAY), term };
  };
  const appeal = step(decided, (special && rules.special) || rules.appeal);
  // Жалобы не было — решение вступает в силу на следующий день после срока апелляции; была — в день постановления
  const force = ruled || new Date(parse(appeal.date).getTime() + DAY);
  return {
    court, decision: iso(decided), today: iso(today), appeal,
    legalForce: { date: iso(force), byRuling: Boolean(ruled) },
    cassation: step(force, rules.cassation),
    verifiedOn: VERIFIED_ON,
  };
};

/**
 * Исковая давность по виду требования. Сроки и ссылки взяты из текста кодексов в базе законов (редакции: ГК 25.07.2026,
 * ТК 15.10.2026, СК 14.08.2026). Срок истекает в соответствующее число последнего месяца или года (ГК ст. 147);
 * переноса с нерабочего дня статья не даёт, поэтому его здесь нет. Приостановление и перерыв (ГК ст. 156, 157) не считаются.
 */
const LIMITS_CHECKED = '2026-12-18';
const LIMITS = {
  general: { term: { months: 36 }, ref: 'ГК РУз, ст. 150', url: 'https://lex.uz/ru/docs/111181#160038' },
  cargo: { term: { months: 12 }, ref: 'ГК РУз, ст. 724', url: 'https://lex.uz/ru/docs/180550#187737' },
  laborReinstate: { term: { months: 3 }, ref: 'ТК РУз, ст. 560', url: 'https://lex.uz/ru/docs/6257291#6269214' },
  laborOther: { term: { months: 6 }, ref: 'ТК РУз, ст. 560', url: 'https://lex.uz/ru/docs/6257291#6269214' },
  laborDamage: { term: { months: 12 }, ref: 'ТК РУз, ст. 560', url: 'https://lex.uz/ru/docs/6257291#6269214' },
  harm: { term: null, ref: 'ГК РУз, ст. 163', url: 'https://lex.uz/ru/docs/111181#160086' },
  family: { term: null, ref: 'СК РУз, ст. 12', url: 'https://lex.uz/ru/docs/104723#160528' },
};

/** kind — ключ LIMITS; from — 'YYYY-MM-DD', день, с которого считается срок. term: null — давность не применяется. */
const limitation = ({ kind, from }, now = new Date()) => {
  const rule = LIMITS[kind];
  const start = parse(from);
  if (!rule) throw Object.assign(new Error('Выберите вид требования'), { status: 400 });
  const base = { kind, ref: rule.ref, url: rule.url, term: rule.term, checkedOn: LIMITS_CHECKED };
  if (!rule.term) return base;
  if (!start) throw Object.assign(new Error('Укажите дату, с которой считать срок'), { status: 400 });
  const today = todayTashkent(now);
  if (start > today) throw Object.assign(new Error('Эта дата ещё не наступила'), { status: 400 });
  const date = addTerm(start, rule.term);
  return { ...base, from: iso(start), date: iso(date), daysLeft: Math.round((date - today) / DAY) };
};

module.exports = { appealTerms, limitation, COURTS: Object.keys(RULES), LIMIT_KINDS: Object.keys(LIMITS) };
