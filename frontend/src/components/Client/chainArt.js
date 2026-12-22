import React from 'react';
import { iconOf } from './chainIcons';

/**
 * Рисунки листов доски: человек, компания, холдинг, договор, накладная, платёж, претензия, ответ, иск, суд, «бумаги нет».
 * Тонкая линия цвета стороны (--c) и мягкая заливка (--l), 64×64 вокруг центра. Глаз узнаёт предмет раньше, чем читает подпись.
 */
const PAGE = <><path d="M-18-26h24l12 12v40h-36z" fill="var(--paper)" /><path d="M6-26v12h12" fill="var(--l)" /></>;
export const ART = {
  person: <><circle cy="-14" r="11" fill="var(--l)" /><path d="M-22 24c0-14 9-21 22-21s22 7 22 21z" fill="var(--l)" /><path d="M-4 4l4 8 4-8" /></>,
  company: <><path d="M-14-26h28v50h-28z" fill="var(--l)" /><path d="M14-6h14v30H14" /><path d="M-7-17h4M3-17h4M-7-8h4M3-8h4M-7 1h4M3 1h4M20 3h3M20 11h3M-4 24v-10h8v10M-30 24h62" /></>,
  holding: <><path d="M-26-2h16v26h-16zM10-2h16v26H10z" fill="var(--paper)" /><path d="M-10-28h20v52h-20z" fill="var(--l)" /><path d="M-4-20h8M-4-12h8M-4-4h8M-4 4h8M-21 6h6M15 6h6M-21 14h6M15 14h6M-32 24h64" /></>,
  contract: <>{PAGE}<path d="M-10-12h12M-10-4h20" opacity=".55" /><path d="M-11 13c3-7 5-6 4-2s3 4 5 0 2 2 4 1" /><circle cx="9" cy="11" r="6" fill="var(--l)" /></>,
  waybill: <>{PAGE}<path d="M-10-10h18" opacity=".55" /><path d="M-11 0h13v11h-13zM2 4h5l3 3v4H2" fill="var(--l)" /><circle cx="-6" cy="13" r="2.2" fill="var(--paper)" /><circle cx="6" cy="13" r="2.2" fill="var(--paper)" /></>,
  act: <>{PAGE}<path d="M-10-12h20M-10-4h20" opacity=".55" /><path d="M-8 8l6 6 11-12" /></>,
  money: <><rect x="-22" y="-22" width="52" height="30" rx="4" opacity=".45" /><rect x="-26" y="-14" width="52" height="30" rx="4" fill="var(--l)" /><circle cy="1" r="7" fill="var(--paper)" /><path d="M-18 1h3M15 1h3" /></>,
  claim: <><rect x="-24" y="-16" width="48" height="34" rx="3" fill="var(--paper)" /><path d="M-24-14l24 17 24-17" /><circle cx="18" cy="-18" r="9" fill="var(--l)" /><path d="M18-23v5M18-14v.5" /></>,
  reply: <>{PAGE}<path d="M-4-4l-7 7 7 7M-11 3h12a7 7 0 0 1 7 7v4" /></>,
  lawsuit: <>{PAGE}<path d="M0 14V-6M-7 1l7-7 7 7" /></>,
  ruling: <>{PAGE}<path d="M-10-12h20M-10-4h14" opacity=".55" /><circle cx="2" cy="10" r="8" fill="var(--l)" /><path d="M-2 10l3 3 5-6" /></>,
  court: <><path d="M0-28L30-12v4h-60v-4z" fill="var(--l)" /><path d="M-22-4v22M-8-4v22M8-4v22M22-4v22" strokeWidth="3.2" /><path d="M-30 22h60" /></>,
  duty: <>{PAGE}<circle cy="4" r="10" fill="var(--l)" /><path d="M0-2v6l4 3" /></>,
  doc: <>{PAGE}<path d="M-10-8h20M-10 0h20M-10 8h14" opacity=".55" /></>,
  drawn: <>{PAGE}<path d="M-9 12l3-10 13-13 7 7-13 13zM-6 2l7 7" fill="var(--l)" /></>,
  missing: <><path d="M-18-26h24l12 12v40h-36z" strokeDasharray="4 4" /><path d="M-5-4a5 5 0 1 1 7 4.5c-2 1-2 2-2 4M0 11v.5" /></>,
};

const WORDS = [
  [/ответ на претенз|возраж|отзыв|e'tiroz|эътироз|objection|reply|response/i, 'reply'],
  [/претенз|talabnoma|талабнома|требовани|demand|claim letter/i, 'claim'],
  // не «риск» и не «срок исковой давности»: иск только с начала слова
  [/(?<![а-яё])иск(?!ов\S* давн)|жалоб|da'vo|даъво|shikoyat|шикоят|lawsuit|appeal/i, 'lawsuit'],
  [/решени|постановлен|определени|приговор|исполнительн|qaror|қарор|ҳукм|ruling|judgment|writ/i, 'ruling'],
  [/договор|соглашени|контракт|спецификац|shartnoma|шартнома|contract|agreement/i, 'contract'],
  [/накладн|поставк|отгруз|yuk xati|юк хати|waybill|delivery/i, 'waybill'],
  [/(?<![а-яё])акт(?!ив)|далолатнома|dalolatnoma/i, 'act'], // не «фактура», «контакт», «активы»
  [/оплат|платёж|платеж|перевод|деньг|to'lov|тўлов|payment/i, 'money'],
];

/** Что нарисовать: участник — по виду (холдинг по слову в имени или роли), звено — по смыслу названия. */
// raw — название, как оно в деле: перевод на язык экрана рисунок и раздел не меняет
const wordOf = (item) => WORDS.find(([re]) => re.test(item.raw || item.title || ''))?.[1];
export const artOf = (item) => {
  if (item.kind === 'company') return /холдинг|групп|group|holding/i.test(`${item.name || item.title} ${item.role || ''}`) ? 'holding' : 'company';
  if (item.kind === 'person') return 'person';
  if (item.kind === 'court' || item.kind === 'agency') return 'court';
  if (item.proof === 'missing') return 'missing';
  if (item.duty) return 'duty';
  const word = wordOf(item);
  if (word) return word;
  if (item.proof === 'drawn') return 'drawn';
  return iconOf(item) === 'money' ? 'money' : item.duty ? 'duty' : 'doc';
};

// Раздел дела, куда встаёт звено: 0 начало, 1 договор, 2 исполнение, 3 претензия, 4 суд
const PART = { contract: 1, waybill: 2, act: 2, money: 2, duty: 2, claim: 3, reply: 3, lawsuit: 4, ruling: 4, court: 4 };
export const partOf = (item) => PART[artOf(item)] || 0;

/** Слои дела: включаются и выключаются по одному. Участники — свой слой, звено — по разделу, который назвал elex, или по словам названия. */
export const LAYERS = ['parties', 'contract', 'performance', 'claim', 'dispute', 'court'];
const LAYER = { contract: 'contract', waybill: 'performance', act: 'performance', money: 'performance', claim: 'claim', reply: 'dispute', lawsuit: 'court', ruling: 'court', court: 'court' };
/** Map id → слой. Звено без своих примет («Сертификат», «Звонок») идёт за причиной, без причины — за следствием. */
export const layersOf = (chain) => {
  const out = new Map();
  chain.forEach((e) => { const own = (LAYERS.includes(e.part) && e.part) || LAYER[wordOf(e)] || (e.duty && 'performance'); if (own) out.set(e.id, own); });
  const deep = (list) => list.map((id) => LAYERS.indexOf(out.get(id))).filter((n) => n > 0);
  for (let grew = true; grew;) {
    grew = false;
    chain.forEach((e) => {
      if (out.has(e.id)) return;
      const up = deep(e.from.map((f) => f.id));
      if (up.length) { out.set(e.id, LAYERS[Math.max(...up)]); grew = true; }
    });
  }
  [...chain].reverse().forEach((e) => {
    if (out.has(e.id)) return;
    const next = deep(chain.filter((x) => x.from.some((f) => f.id === e.id)).map((x) => x.id));
    out.set(e.id, next.length ? LAYERS[Math.min(...next)] : 'contract');
  });
  return out;
};

const ChainArt = ({ item }) => (
  <svg className="chain-art" viewBox="-34 -34 68 68" width="64" height="64" aria-hidden="true" data-art={artOf(item)}>
    {ART[artOf(item)]}
  </svg>
);

export default ChainArt;
