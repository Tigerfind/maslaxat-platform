import React from 'react';
import { iconOf } from './chainIcons';

/**
 * Рисунки листов доски в манере своих значков (UI/Icon.js, «Срез с ромбом»): сетка 24, линия, углы под 45°, одна деталь — ромб.
 * Линия графитовая, цвет стороны (--c) несёт только ромб. Имя: [контур, ромб [x, y, полуразмер]].
 * Те же данные для PDF — backend/api/src/assets/chainArt.json; chainArt.test.js следит, чтобы они совпадали.
 */
export const ART = {
  person: ['M10.34 4L13.66 4L16 6.34L16 9.66L13.66 12L10.34 12L8 9.66L8 6.34ZM4.5 20.5V17.5L7.5 14.5H16.5L19.5 17.5V20.5', [12, 18, 1.6]],
  company: ['M5 20.5V6L7.5 3.5H14V20.5M14 9.5H17L19 11.5V20.5M3 20.5H21M8 7.5H11M8 11H11', [9.5, 15.8, 1.6]],
  holding: ['M9 20.5V6L11.5 3.5H15V20.5M9 10.5H6L4 12.5V20.5M15 10.5H18L20 12.5V20.5M2.5 20.5H21.5M11 12.5H13M11 16H13', [12, 8, 1.5]],
  contract: ['M6 3.5H14L18 7.5V20.5H6ZM9 8H12M9 11.5H15M8.5 17L10 15L11 17L12 16', [14.7, 16.4, 1.6]],
  waybill: ['M3 6.5H14V16.5H3ZM14 10H18L21 13V16.5H14M6.8 16.5L8.2 16.5L9.2 17.5L9.2 18.9L8.2 19.9L6.8 19.9L5.8 18.9L5.8 17.5ZM16.5 16.5L17.9 16.5L18.9 17.5L18.9 18.9L17.9 19.9L16.5 19.9L15.5 18.9L15.5 17.5Z', [8.5, 11.5, 1.7]],
  act: ['M6 3.5H14L18 7.5V20.5H6ZM12 8H12.8M9 14L11.5 16.5L15.5 11.5', [9.8, 8, 1.4]],
  money: ['M3 7H21V17H3ZM6 12H7M17 12H18', [12, 12, 2.3]],
  claim: ['M3.5 6H20.5V18H3.5ZM3.5 6.5L12 12.5L20.5 6.5', [12, 15.4, 1.5]],
  reply: ['M4.5 5H19.5V16H11L7 19.5V16H4.5ZM10.5 8L8 10.5L10.5 13M8 10.5H12.5', [15.6, 10.5, 1.5]],
  lawsuit: ['M6 3.5H14L18 7.5V20.5H6ZM12 17.5V11M9 13.5L12 10.5L15 13.5', [9.8, 7.4, 1.4]],
  ruling: ['M12 3L15 6L9 12L6 9ZM12.5 8.5L20 16L18 18L10.5 10.5M4 20.5H14', [7.5, 16.5, 1.6]],
  court: ['M12 3.5L20.5 8V10H3.5V8ZM6 10V17.5M9 10V17.5M15 10V17.5M18 10V17.5M3.5 20.5H20.5M5 17.5H19', [12, 13.8, 1.6]],
  duty: ['M8.48 3.5L15.52 3.5L20.5 8.48L20.5 15.52L15.52 20.5L8.48 20.5L3.5 15.52L3.5 8.48ZM12 7V12', [14.6, 13.8, 1.6]],
  doc: ['M6 3.5H14L18 7.5V20.5H6ZM12.5 12H15M9 16H13', [9.6, 12, 1.5]],
  drawn: ['M5 19V15.5L15.5 5L19 8.5L8.5 19ZM13 7.5L16.5 11', [16.5, 18, 1.5]],
  missing: ['M6 3.5H14L18 7.5V20.5H6Z', [12, 13, 1.8]],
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

const ChainArt = ({ item, size = 50 }) => {
  const name = artOf(item);
  const [d, [x, y, r]] = ART[name];
  return (
    <svg className="chain-art" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" data-art={name}>
      <path d={d} />
      <path className="chain-gem" d={`M${x} ${y - r}L${x + r} ${y}L${x} ${y + r}L${x - r} ${y}Z`} />
    </svg>
  );
};

export default ChainArt;
