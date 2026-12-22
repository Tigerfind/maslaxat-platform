import { boundsOf, place, route, W, PIC } from './boardLayout';

const names = ['Договор поставки № 14 от 1 марта 2026 года', 'Накладная № 187', 'Акт сверки взаимных расчётов', 'Оплатить поставленный товар в течение 30 дней', 'Претензия № 3', 'Ответ на претензию с возражением по качеству', 'Исковое заявление'];
const nodes = new Map([...names.map((name, i) => [`e${i + 1}`, { name, subs: 1 }]), ['p1', { name: 'Шахар Маркет', subs: 0 }], ['p2', { name: 'Юсупов А. А.', subs: 1 }], ['p3', { name: 'Барака Текстиль', subs: 0 }]]);
const rows = [{ men: ['p2'], org: 'p1' }, { men: [], org: 'p3' }];
const e = (id, ...from) => ({ id, from });
const cols = [[e('e1')], [e('e2', 'e1'), e('e4', 'e1')], [e('e3', 'e2')], [e('e5', 'e3', 'e4')], [e('e6', 'e5')], [e('e7', 'e5', 'e6', 'e1')]];
const links = [['p2', 'p1', 'учредитель · 60%'], ['p1', 'e1', 'покупатель'], ['p3', 'e1', 'поставщик'], ['e1', 'e2', 'поставка по договору'], ['e1', 'e4', 'срок оплаты'], ['e2', 'e3', 'сверили долг'], ['e3', 'e5', 'долг признан'], ['e4', 'e5', 'не оплатили в срок'], ['e5', 'e6', 'ответили отказом'], ['e5', 'e7', 'претензионный порядок соблюдён'], ['e6', 'e7', 'спор не решён'], ['e1', 'e7', 'подсудность'], ['p1', 'e6', 'подписал']].map(([from, to, label]) => ({ from, to, label }));
const over = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
const rects = (boxes) => [...boxes.values()].flatMap((b) => [{ l: b.x + (W - PIC) / 2, r: b.x + (W + PIC) / 2, t: b.y, b: b.y + PIC }, { l: b.x + 4, r: b.x + W - 4, t: b.y + PIC, b: b.y + b.h }]);
const clean = (boxes) => {
  const spots = route(links, boxes).filter((l) => l.spot).map((l) => l.spot);
  spots.forEach((s, i) => { rects(boxes).forEach((r) => expect(over(s, r)).toBe(false)); spots.slice(i + 1).forEach((o) => expect(over(s, o)).toBe(false)); });
  return spots.length;
};

test('листы не ложатся друг на друга, подписи — ни на листы, ни друг на друга', () => {
  const { boxes } = place({ nodes, rows, cols });
  const list = [...boxes.values()];
  list.forEach((a, i) => list.slice(i + 1).forEach((b) => expect(a.x < b.x + W && b.x < a.x + W && a.y < b.y + b.h && b.y < a.y + a.h).toBe(false)));
  expect(clean(boxes)).toBeGreaterThanOrEqual(links.length - 3); // почти у каждой нити подпись видна
});

test('передвинутый лист стоит, где его оставили; остальные его обходят; подписи и тогда ничего не закрывают', () => {
  const free = place({ nodes, rows, cols }).boxes;
  const pos = { e5: { x: free.get('e2').x + 30, y: free.get('e2').y + 10 } };
  const { boxes } = place({ nodes, rows, cols, pos });
  expect(boxes.get('e5')).toMatchObject(pos.e5);
  expect(boxes.get('e2').y).not.toBe(free.get('e2').y);
  clean(boxes);
});

test('края схемы охватывают все листы', () => {
  const { boxes, top } = place({ nodes, rows, cols });
  const b = boundsOf(boxes, top);
  expect(b.y).toBe(top);
  boxes.forEach((x) => expect(x.x + W).toBeLessThanOrEqual(b.x + b.w));
});

test('длинная подпись ложится целиком в две строки, у нити есть остриё', () => {
  const at = new Map([['a', { x: 0, y: 0, h: 140 }], ['b', { x: 244, y: 0, h: 140 }]]);
  const [l] = route([{ from: 'a', to: 'b', label: 'срок пошёл со дня поставки' }], at);
  expect(l.text.replace('\n', ' ')).toBe('срок пошёл со дня поставки');
  expect(l.text).toContain('\n');
  expect(l.tip).toMatch(/^M[-\d. ]+ L[-\d. ]+ L[-\d. ]+$/);
});
