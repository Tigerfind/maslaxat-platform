// Что известно из дела, профиля и анкеты → значения пробелов по словам подсказки. Уже заполненное не трогаем.
// Правила идут сверху вниз; null значит «такого сведения нет, не угадываем».
const OWN = { client: /заказчик|клиент|доверител|мижоз/i, lawyer: /исполнител|юрист|адвокат|поверенн|представител/i };
const PARTY = /заказчик|клиент|доверител|мижоз|исполнител|юрист|адвокат|поверенн|представител|арендатор|арендодател|продав|покупател|за[её]мщик|займодав|ист[це]|ответчик|должник|кредитор|работник|работодател|супруг|наследник/i;
// Анкета описывает самого человека: «паспорт» и «паспорт заказчика» у клиента — его, «паспорт арендатора» — неизвестно чей
const mine = (hint, role) => !PARTY.test(hint) || OWN[role]?.test(hint);
// Третье значение — запасной ключ: у юриста «адрес исполнителя» — это адрес бюро
const FACT_RULES = [
  [/лиценз/i, 'license'],
  [/выдан/i, 'passportIssued'],
  [/паспорт/i, 'passport'],
  [/пинфл|жшшир/i, 'pinfl'],
  [/(^|[^а-яё])(инн|стир)([^а-яё]|$)/i, 'inn'],
  [/рожд/i, 'birth'],
  [/(расч[её]тн|^сч[её]т|р\/с)/i, 'account'],
  [/банк|мфо/i, 'bank'],
  [/адрес.*(бюро|фирм|коллеги|офис)|юридический адрес/i, 'firmAddress', 'address'],
  [/адрес|прожива|прописк/i, 'address', 'firmAddress'],
  [/бюро|коллеги|фирм|наименование/i, 'firm'],
];
const RULES = [
  ...FACT_RULES.map(([pattern, key, spare]) => [pattern, (f, hint) => (mine(hint, f.role) ? f.own[key] || f.own[spare] : null)]),
  [/телефон/i, (f) => f.phone],
  [/^дата|сегодня|^сана/i, (f) => f.today],
  [/заказчик|клиент|доверител|мижоз/i, (f) => f.client],
  [/исполнител|юрист|адвокат|поверенн|представител/i, (f) => f.lawyer],
  [/ставк|в час/i, (f) => f.rate],
  [/^(фио|ф\.\s?и\.\s?о\.?|имя)$/i, (f) => f.self],
];

// Клиенту — паспорт и адрес, юристу — реквизиты для шапки и подписи договора
export const FACT_KEYS = {
  client: ['fullName', 'passport', 'passportIssued', 'pinfl', 'birth', 'address'],
  business: ['firm', 'inn', 'account', 'bank'], // клиент-предприниматель или фирма: отдельная складка в анкете
  lawyer: ['fullName', 'license', 'firm', 'firmAddress', 'inn', 'account', 'bank'],
};

export const factsOf = (user, role, matter, own = {}) => {
  const self = own.fullName || user?.name; // в документ идёт имя как в паспорте, если человек его вписал
  return {
    role, own, self,
    today: new Date().toLocaleDateString('ru-RU'),
    phone: role === 'client' ? user?.phone : undefined, // телефон клиента юристу платформа не отдаёт
    client: role === 'client' ? self : matter?.client?.name,
    lawyer: role === 'lawyer' ? self : matter?.lawyer?.name,
    rate: matter?.rate ? String(matter.rate).replace(/\B(?=(\d{3})+$)/g, ' ') : undefined,
  };
};

export const autofill = (blanks, values, facts) => {
  const added = {};
  for (const hint of blanks) {
    if (values[hint]?.trim()) continue;
    const rule = RULES.find(([pattern]) => pattern.test(hint));
    const value = rule && rule[1](facts, hint);
    if (value) added[hint] = value;
  }
  return { values: { ...values, ...added }, added: Object.keys(added).length };
};

/** Что человек вписал на листе о себе и чего ещё нет в анкете: предложим запомнить. */
export const learn = (blanks, values, role, own = {}) => {
  const found = {};
  for (const hint of blanks) {
    const value = values[hint]?.trim();
    const key = value && mine(hint, role) && FACT_RULES.find(([pattern]) => pattern.test(hint))?.[1];
    if (key && (FACT_KEYS[role].includes(key) || (role === 'client' && FACT_KEYS.business.includes(key))) && !own[key] && !found[key] && (key !== 'pinfl' || /^\d{14}$/.test(value))) found[key] = value;
  }
  return found;
};
