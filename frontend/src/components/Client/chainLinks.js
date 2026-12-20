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
