import React from 'react';

// Тонкие значки листов доски: по ним глаз отличает человека от компании и иск от решения, не читая подпись
const PATHS = {
  person: 'M8 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM3.5 14c0-2.5 2-4.5 4.5-4.5s4.5 2 4.5 4.5',
  company: 'M2.5 14V4.5l5-2v11.5M7.5 6h6v8M2 14h12M4.5 6.5v.01M4.5 9v.01M4.5 11.5v.01M10 8.5h1.5M10 11h1.5',
  court: 'M2 6 8 2.5 14 6M3 6h10M4 6.5v5M8 6.5v5M12 6.5v5M2.5 13.5h11',
  contract: 'M4 1.5h5.5L12.5 4.5V14.5h-8.5ZM9.5 1.5v3h3M6 7.5h4.5M6 10h4.5M6 12.5l1-1 1 1 1-1',
  claim: 'M4 1.5h5.5L12.5 4.5V14.5h-8.5ZM9.5 1.5v3h3M8.5 6.5v3.5M8.5 12v.01',
  ruling: 'M8 2v12M5 14h6M3 5h10M3 5 1.5 9h3L3 5ZM13 5l-1.5 4h3L13 5Z',
  money: 'M2 4.5h12v7H2ZM8 9.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3ZM4 6.5v.01M12 9.5v.01',
  objection: 'M2.5 3.5h11v7H8l-3 2.5v-2.5H2.5ZM6 6h4M6 8h2.5',
  duty: 'M8 1.5v13M3 4.5h10M3 4.5 1.5 8.5h3ZM13 4.5l-1.5 4h3Z',
  doc: 'M4 1.5h5.5L12.5 4.5V14.5h-8.5ZM9.5 1.5v3h3M6 8h4.5M6 10.5h4.5',
  missing: 'M4 1.5h5.5L12.5 4.5V14.5h-8.5ZM9.5 1.5v3h3M6.5 8l3 3M9.5 8l-3 3',
  drawn: 'M10.5 2.5l3 3-8 8H2.5v-3ZM9 4l3 3',
};

const KINDS = [
  [/жалоб|возраж|отзыв|ответ на претенз|shikoyat|e'tiroz|appeal|objection/i, 'objection'],
  [/решени|постановлен|определени|приговор|qaror|hal qiluv|ruling|judgment/i, 'ruling'],
  [/иск|претенз|требован|da'vo|talabnoma|claim|lawsuit/i, 'claim'],
  [/договор|соглашени|контракт|спецификац|shartnoma|contract|agreement/i, 'contract'],
  [/оплат|платёж|платеж|перевод|долг|зарплат|сум\b|to'lov|payment|salary/i, 'money'],
];

/** Значок листа: участник — по виду, звено — по смыслу названия. */
export const iconOf = (item) => {
  if (item.kind && PATHS[item.kind]) return item.kind;
  if (item.kind === 'agency') return 'court';
  if (item.proof === 'missing') return 'missing';
  if (item.proof === 'drawn') return 'drawn';
  if (item.duty) return 'duty';
  return KINDS.find(([re]) => re.test(item.title || ''))?.[1] || 'doc';
};

const ChainIcon = ({ item }) => (
  <svg className="chain-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" data-icon={iconOf(item)}>
    <path d={PATHS[iconOf(item)]} />
  </svg>
);

export default ChainIcon;
