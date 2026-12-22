/**
 * Геометрия доски без экрана: где стоят листы, как идут нити и куда лечь подписи. Одна и та же для полотна и для PDF.
 * Лист — рисунок 80×80 по центру полосы 176, под ним вид, имя и строки помельче.
 */
export const W = 176;
export const PIC = 80;
const COL = 244;
const GAP = 34;
const HEAD = 40; // место под название раздела над столбцом

/** Сколько строк займёт имя: переносится по словам, больше трёх не показываем. */
const rowsOf = (name) => { let rows = 1; let line = 0; name.split(' ').forEach((w) => { const wide = w.length * 7.7; if (line && line + 4 + wide > W - 8) { rows += 1; line = wide; } else line += (line ? 4 : 0) + wide; }); return Math.min(3, rows); };
/** Высота листа по тексту — как на экране: вид, строки имени и мелкие строки. */
export const heightOf = ({ name = '', subs = 0 }) => PIC + 28 + (rowsOf(name) + subs) * 20;

const hit = (a, b, gap = 0) => a.l < b.r + gap && a.r > b.l - gap && a.t < b.b + gap && a.b > b.t - gap;
const frame = (b) => ({ l: b.x, r: b.x + W, t: b.y, b: b.y + b.h });

/** Столбик по высоте: каждый лист тянется к своей причине, но друг на друга не ложатся. */
const stack = (ids, want, h) => {
  const list = [...ids].sort((a, b) => want(a) - want(b));
  let y = -Infinity;
  const at = list.map((id) => { y = Math.max(want(id), y); const top = y; y += h(id) + GAP; return top; });
  const drift = at.length ? at.reduce((s, top, i) => s + top - want(list[i]), 0) / at.length : 0;
  const shift = Math.min(drift, at[0] ?? 0); // столбец поднимаем к середине причин, но не выше верхнего края
  return list.map((id, i) => [id, at[i] - shift]);
};

/**
 * nodes: Map id → { name, subs }; rows: [{ men: [id], org: id | null }] — люди слева от своей компании; cols: [[{ id, from: [id] }]] по шагам дела;
 * pos — куда человек передвинул листы: такие стоят, где он их оставил, остальные встают на своё место и обходят их.
 * Возвращает { boxes: Map id → { x, y, h }, heads: [x столбца] }
 */
export const place = ({ nodes, rows, cols, pos = {} }) => {
  const h = (id) => heightOf(nodes.get(id));
  const auto = new Map();
  const people = rows.some((r) => r.men.length);
  const orgX = people ? COL : 0;
  let y = 0;
  rows.forEach(({ men, org }) => {
    const tall = men.reduce((s, id) => s + h(id) + GAP, -GAP);
    const full = Math.max(tall, org ? h(org) : 0);
    let my = y + (full - tall) / 2;
    men.forEach((id) => { auto.set(id, { x: 0, y: my }); my += h(id) + GAP; });
    if (org) auto.set(org, { x: orgX, y: y + (full - h(org)) / 2 });
    y += full + GAP;
  });
  const start = rows.length ? orgX + (rows.some((r) => r.org) || !people ? COL : 0) + 20 : 0;
  const heads = [];
  cols.forEach((col, i) => {
    if (!col) return;
    heads[i] = start + i * COL;
    const want = (id) => { const ys = col.find((e) => e.id === id).from.map((f) => auto.get(f)?.y).filter((v) => v !== undefined); return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0; };
    stack(col.map((e) => e.id), want, h).forEach(([id, top]) => auto.set(id, { x: heads[i], y: top }));
  });
  const boxes = new Map();
  const fixed = [...auto.keys()].filter((id) => pos[id]);
  fixed.forEach((id) => boxes.set(id, { ...pos[id], h: h(id), moved: true }));
  auto.forEach((at, id) => {
    if (boxes.has(id)) return;
    const box = { ...at, h: h(id) };
    if (fixed.length) for (let i = 0; i < 80; i += 1) { const over = [...boxes.values()].find((b) => hit(frame(box), frame(b), 6)); if (!over) break; box.y = over.y + over.h + GAP; }
    boxes.set(id, box);
  });
  return { boxes, heads, top: -HEAD };
};

/** Прямоугольники листа: рисунок и подпись отдельно — между рисунками соседей нитям и подписям просторно. */
const rectsOf = (b) => [
  { l: b.x + (W - PIC) / 2, r: b.x + (W + PIC) / 2, t: b.y, b: b.y + PIC },
  { l: b.x + 4, r: b.x + W - 4, t: b.y + PIC, b: b.y + b.h },
];
const bez = ([a, b, c, d], t) => { const u = 1 - t; return u * u * u * a + 3 * u * u * t * b + 3 * u * t * t * c + t * t * t * d; };
const TS = Array.from({ length: 21 }, (_, i) => (i + 1) / 22);
const BOWS = [0, -46, 46, -90, 90, -140, 140, -200, 200, -270, 270];
const r1 = (n) => Math.round(n * 10) / 10;

const crosses = (pts, r) => pts.some(([x, y]) => x > r.l && x < r.r && y > r.t && y < r.b);

const pathOf = (a, b, all, from, to) => {
  const ca = { x: a.x + W / 2, y: a.y + PIC / 2 };
  const cb = { x: b.x + W / 2, y: b.y + PIC / 2 };
  const way = Math.sign(cb.x - ca.x) || 1;
  // лист почти под другим: нить выходит вниз из-под подписи, а не вбок с петлёй
  const side = Math.abs(cb.x - ca.x) >= PIC + 30 && Math.abs(cb.y - ca.y) < Math.abs(cb.x - ca.x) * 1.8;
  let best;
  for (const o of BOWS) {
    let xs; let ys;
    if (side) {
      const s = ca.x + (way * PIC) / 2; const e = cb.x - (way * PIC) / 2; const m = (s + e) / 2;
      xs = [s, m, m, e]; ys = [ca.y, ca.y + o, cb.y + o, cb.y];
    } else {
      const down = cb.y >= ca.y;
      const s = down ? a.y + a.h + 2 : a.y - 2; const e = down ? b.y - 2 : b.y + b.h + 2; const m = (s + e) / 2;
      xs = [ca.x, ca.x + o, cb.x + o, cb.x]; ys = [s, m, m, e];
    }
    const pts = TS.map((t) => [bez(xs, t), bez(ys, t)]);
    // свой рисунок нить касается всегда; у вертикальной нити и своя подпись не помеха
    const hits = all.reduce((n, [id, rects]) => n + rects.filter((r, i) => !((id === from || id === to) && (i === 0 || !side)) && crosses(pts, r)).length, 0);
    const score = hits * 10 + Math.abs(o) / 60;
    if (!best || score < best.score) best = { score, xs, ys };
    if (!hits) break;
  }
  return best;
};

const LETTER = 7.3; // ширина буквы подписи 12px с запасом
const LINE = 15;
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
/** Длинную подпись делим пополам по словам: две короткие строки помещаются между листами, где одна не влезает. */
const halves = (s) => {
  const words = s.split(' '); let best = null;
  for (let i = 1; i < words.length; i += 1) { const two = [words.slice(0, i).join(' '), words.slice(i).join(' ')]; const wide = Math.max(two[0].length, two[1].length); if (!best || wide < best.wide) best = { wide, text: two.join('\n') }; }
  return best && best.wide <= 24 ? best.text : null;
};
/** Остриё у конца нити: видно, что из чего вытекает. */
const tipOf = (xs, ys) => {
  const [x, y] = [xs[3], ys[3]]; const a = Math.atan2(y - bez(ys, 0.93), x - bez(xs, 0.93));
  const wing = (turn) => `${r1(x - 10 * Math.cos(a + turn))} ${r1(y - 10 * Math.sin(a + turn))}`;
  return `M${wing(0.5)} L${r1(x)} ${r1(y)} L${wing(-0.5)}`;
};
const SPOTS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74];
const LIFT = [-11, 12, 0, -24, 25]; const LIFT2 = [-19, 20, 0, -32, 33];

/**
 * links: [{ from, to, label, ...что угодно }] в порядке важности подписи. Нить обходит чужие листы,
 * подпись ложится только на пустое место: не на листы и не на другие подписи. Места нет — подписи нет, она есть в карточке нити.
 */
export const route = (links, boxes, { labels = true } = {}) => {
  const all = [...boxes].map(([id, b]) => [id, rectsOf(b)]);
  const busy = all.flatMap(([, rects]) => rects);
  return links.map((l) => {
    const a = boxes.get(l.from); const b = boxes.get(l.to);
    if (!a || !b || l.from === l.to) return null;
    const { xs, ys } = pathOf(a, b, all, l.from, l.to);
    const out = { ...l, d: `M${r1(xs[0])} ${r1(ys[0])} C${r1(xs[1])} ${r1(ys[1])}, ${r1(xs[2])} ${r1(ys[2])}, ${r1(xs[3])} ${r1(ys[3])}`, x: r1(bez(xs, 0.5)), y: r1(bez(ys, 0.5)), text: '', tip: tipOf(xs, ys) };
    if (!labels || !l.label || l.mute) return out;
    const two = l.label.length > 16 && halves(l.label);
    for (const text of new Set([l.label.length <= 26 && l.label, two, cut(l.label, 26), cut(l.label, 16)].filter(Boolean))) {
      const rows = text.split('\n');
      const half = (Math.max(...rows.map((r) => r.length)) * LETTER) / 2 + 3;
      for (const t of SPOTS) for (const up of rows.length > 1 ? LIFT2 : LIFT) {
        const x = bez(xs, t); const y = bez(ys, t) + up;
        const spot = { l: x - half, r: x + half, t: y - (LINE * rows.length) / 2, b: y + (LINE * rows.length) / 2 };
        if (busy.some((r) => hit(spot, r, 1))) continue;
        busy.push(spot);
        return { ...out, x: r1(x), y: r1(y), text, spot };
      }
    }
    return out;
  }).filter(Boolean);
};

/** Края всей схемы — чтобы показать её целиком. */
export const boundsOf = (boxes, top = 0) => {
  const list = [...boxes.values()];
  if (!list.length) return null;
  const x = Math.min(...list.map((b) => b.x)); const y = Math.min(top, ...list.map((b) => b.y));
  return { x, y, w: Math.max(...list.map((b) => b.x + W)) - x, h: Math.max(...list.map((b) => b.y + b.h)) - y };
};
