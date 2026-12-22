const KINDS = [
  [/жалоб|возраж|отзыв|ответ на претенз|shikoyat|e'tiroz|appeal|objection/i, 'objection'],
  [/решени|постановлен|определени|приговор|qaror|hal qiluv|ruling|judgment/i, 'ruling'],
  [/иск|претенз|требован|da'vo|talabnoma|claim|lawsuit/i, 'claim'],
  [/договор|соглашени|контракт|спецификац|shartnoma|contract|agreement/i, 'contract'],
  [/оплат|платёж|платеж|перевод|долг|зарплат|сум\b|to'lov|payment|salary/i, 'money'],
];

/** Вид листа: участник — по роду, звено — по смыслу названия. Рисунок — в chainArt.js. */
export const iconOf = (item) => {
  if (['person', 'company', 'court'].includes(item.kind)) return item.kind;
  if (item.kind === 'agency') return 'court';
  if (item.proof === 'missing') return 'missing';
  if (item.proof === 'drawn') return 'drawn';
  if (item.duty) return 'duty';
  return KINDS.find(([re]) => re.test(item.title || ''))?.[1] || 'doc';
};
