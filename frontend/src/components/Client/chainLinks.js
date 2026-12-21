/** Родня звена: up — из чего оно вытекает (до самого начала), down — что вытекает из него, links — пары [откуда, куда] между ними. */
export const kinOf = (chain, id) => {
  const walk = (next) => {
    const seen = new Set();
    const stack = [id];
    while (stack.length) for (const n of next(stack.pop())) if (n !== id && !seen.has(n)) { seen.add(n); stack.push(n); }
    return seen;
  };
  const up = walk((n) => (chain.find((e) => e.id === n)?.from || []).map((f) => f.id));
  const down = walk((n) => chain.filter((e) => e.from.some((f) => f.id === n)).map((e) => e.id));
  const line = (set) => chain.flatMap((e) => e.from.map((f) => [f.id, e.id])).filter(([a, b]) => [a, b].every((n) => n === id || set.has(n)));
  return { up, down, links: [...line(up), ...line(down)] };
};

/** Шаг звена на доске: на шаг правее самой дальней своей причины; начала цепочки — шаг 0. Петли из ответа ИИ не вешают. */
export const stepsOf = (chain) => {
  const byId = new Map(chain.map((e) => [e.id, e]));
  const step = new Map();
  const of = (id, path = new Set()) => {
    if (step.has(id)) return step.get(id);
    if (path.has(id) || !byId.has(id)) return -1;
    path.add(id);
    const n = 1 + Math.max(-1, ...byId.get(id).from.map((f) => of(f.id, path)));
    path.delete(id);
    step.set(id, n);
    return n;
  };
  chain.forEach((e) => of(e.id));
  return step;
};

/** Цепочка ИИ вместе с начерченным людьми: свои листы встают как звенья, свои нити дописываются к причинам. */
export const withBoard = (chain, board) => {
  const sheets = (board?.sheets || []).map((s) => ({ ...s, proof: 'drawn', from: [] }));
  const all = [...chain, ...sheets];
  const ids = new Set(all.map((e) => e.id));
  const links = (board?.links || []).filter((l) => ids.has(l.from) && ids.has(l.to));
  if (!links.length && !sheets.length) return chain;
  return all.map((e) => {
    const add = links.filter((l) => l.to === e.id && !e.from.some((f) => f.id === l.from));
    return add.length ? { ...e, from: [...e.from, ...add.map((l) => ({ id: l.from, why: '', drawn: true }))] } : e;
  });
};

/** Можно ли протянуть нить a → b: не в себя, не второй раз и без петли (b не должен быть причиной a). */
export const canLink = (chain, a, b) => a !== b
  && !chain.find((e) => e.id === b)?.from.some((f) => f.id === a)
  && !kinOf(chain, a).up.has(b);
