// Ставки госпошлины по искам имущественного характера: закон «О государственной пошлине» (ЗРУ-600), приложение,
// пункты 1 «а», 2 «а», 3 «б¹»; жалобы — половина. Сверено с редакцией из базы законов, дата ниже.
export const FEE_EDITION = '2026-09-12';
export const FEE_LAW_URL = 'https://lex.uz/ru/docs/4680955';
export const FEE_PERCENT = { civil: 4, economic: 2, admin: 2 };

/** Пошлина в сумах: процент от цены иска, но не меньше 1 БРВ; за жалобу половина. */
export const courtFee = ({ court, price, brv, appeal }) => {
  const sum = Number(String(price).replace(/\s/g, ''));
  if (!FEE_PERCENT[court] || !Number.isFinite(sum) || sum <= 0 || !brv) return 0;
  const fee = Math.max((sum * FEE_PERCENT[court]) / 100, brv);
  return Math.round(appeal ? fee / 2 : fee);
};

const DECISION = /решени\S*\s+суд|суд\S*\s+(?:\S+\s+){0,3}?(?:вын[её]с|принял|постановил|решил|отказал|удовлетворил)|sud\s+qaror|суд\s+қарор|court\s+(?:decision|ruled|ruling)/i;

/** Человек пишет ИИ о решении суда: предлагаем посчитать срок жалобы. Дату и вид суда берём, только если они названы. */
export const decisionHint = (text = '') => {
  if (!DECISION.test(text)) return null;
  const d = text.match(/\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/);
  const iso = d && `${d[3]}-${d[2].padStart(2, '0')}-${d[1].padStart(2, '0')}`;
  const court = /экономическ|iqtisodiy|иқтисодий|economic/i.test(text) ? 'economic' : /административн|ma['ʼ’]?muriy|маъмурий|administrative/i.test(text) ? 'admin' : null;
  return { date: iso && !Number.isNaN(Date.parse(iso)) ? iso : null, court };
};

export const calcLink = (hint, base = '/calc') => {
  const query = new URLSearchParams(Object.entries({ tool: 'appeal', date: hint.date, court: hint.court }).filter(([, v]) => v)).toString();
  return `${base}?${query}`;
};
