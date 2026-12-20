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
