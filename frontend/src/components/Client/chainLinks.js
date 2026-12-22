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

/**
 * Цепочка ИИ вместе с начерченным людьми: свои листы встают как звенья, свои нити дописываются к причинам.
 * Отметки юриста на нитях ИИ: «связь неверна» убирает нить, «связь верна» ставит на неё ok — кто подтвердил.
 */
export const withBoard = (chain, board) => {
  const sheets = (board?.sheets || []).filter((s) => !s.kind || s.kind === 'event').map((s) => ({ ...s, proof: 'drawn', from: [] }));
  const all = [...chain, ...sheets];
  const ids = new Set(all.map((e) => e.id));
  const links = (board?.links || []).filter((l) => ids.has(l.from) && ids.has(l.to));
  const marks = new Map((board?.marks || []).map((m) => [`${m.from}>${m.to}`, m]));
  if (!links.length && !sheets.length && !marks.size) return chain;
  return all.map((e) => {
    const add = links.filter((l) => l.to === e.id && !e.from.some((f) => f.id === l.from));
    const from = e.from.filter((f) => marks.get(`${f.id}>${e.id}`)?.ok !== false).map((f) => (marks.get(`${f.id}>${e.id}`)?.ok ? { ...f, ok: marks.get(`${f.id}>${e.id}`).by || 'lawyer' } : f));
    return { ...e, from: [...from, ...add.map((l) => ({ id: l.from, why: '', drawn: true }))] };
  });
};

/** Можно ли протянуть нить a → b: не в себя, не второй раз и без петли (b не должен быть причиной a). */
export const canLink = (chain, a, b) => a !== b
  && !chain.find((e) => e.id === b)?.from.some((f) => f.id === a)
  && !kinOf(chain, a).up.has(b);

/**
 * Кто участвует: люди и компании из разбора ИИ и начерченные вручную, с нитями к звеньям и друг к другу.
 * Нить, где хоть один конец — участник, идёт сюда, а не в причины звена: человек не «шаг» дела.
 */
export const partiesOf = (parties = [], board, chain = []) => {
  const mine = (board?.sheets || []).filter((s) => s.kind === 'person' || s.kind === 'company')
    .map((s) => ({ id: s.id, kind: s.kind, name: s.title, role: s.role || '', side: s.side || 'neutral', seen: true, by: s.by || 'lawyer', text: s.text, ties: [] }));
  const all = [...parties.map((p) => ({ ...p, ties: [...(p.ties || [])] })), ...mine];
  const byId = new Map(all.map((p) => [p.id, p]));
  const ids = new Set([...byId.keys(), ...chain.map((e) => e.id)]);
  for (const l of board?.links || []) {
    if (!ids.has(l.from) || !ids.has(l.to)) continue;
    const [who, to] = byId.has(l.from) ? [l.from, l.to] : [l.to, l.from];
    if (byId.has(who) && !byId.get(who).ties.some((x) => x.to === to)) byId.get(who).ties.push({ to, label: '', drawn: true, from: l.from });
  }
  // Человек, привязанный к компании, стоит внутри её листа
  const inside = new Map(all.filter((p) => p.kind === 'person').map((p) => [p.id, p.ties.find((x) => byId.get(x.to)?.kind === 'company')]).filter(([, x]) => x));
  return { all, byId, inside };
};

/**
 * «А если её не примут?»: убираем бумагу x и смотрим, что падает вслед.
 * Звено падает, если у него были причины и все они упали; held — устояло, хотя одна из причин упала (держится на другой).
 */
export const fallOf = (chain, x) => {
  const gone = new Set([x]);
  for (let grew = true; grew;) {
    grew = false;
    chain.forEach((e) => { if (!gone.has(e.id) && e.from.length && e.from.every((f) => gone.has(f.id))) { gone.add(e.id); grew = true; } });
  }
  const held = chain.filter((e) => !gone.has(e.id) && e.from.some((f) => gone.has(f.id)));
  gone.delete(x);
  return { gone, held };
};

/** Слова дела на языке экрана (words: «как в деле» → перевод). Имена и цитаты не переводятся; raw держит исходное название. */
export const inWords = (chain, parties = [], words = {}) => {
  if (!Object.keys(words).length) return { chain, parties };
  const w = (s) => words[s] || s;
  return {
    chain: chain.map((e) => ({
      ...e, raw: e.title, title: w(e.title), text: w(e.text), ...(e.amount && { amount: w(e.amount) }),
      ...(e.duty && { duty: { ...e.duty, who: w(e.duty.who), to: w(e.duty.to), due: w(e.duty.due) } }), from: (e.from || []).map((f) => ({ ...f, why: w(f.why) })),
    })),
    parties: parties.map((p) => ({ ...p, role: w(p.role), ties: (p.ties || []).map((x) => ({ ...x, label: w(x.label) })) })),
  };
};

/** Два вопроса доска отвечает сама и сразу, без ИИ: кто за кем стоит и чего не хватает. */
export const localAnswers = ({ chain, who, t }) => ({
  who: () => {
    if (!who.all.length) return { a: t('cases.askNoParties'), refs: [] };
    const heads = who.all.filter((p) => !who.inside.has(p.id));
    const lines = heads.map((p) => {
      const members = who.all.filter((m) => who.inside.get(m.id)?.to === p.id).map((m) => `${m.name} — ${who.inside.get(m.id).label || m.role}`);
      return `${p.name}${p.role ? ` (${p.role})` : ''}${members.length ? `: ${members.join('; ')}` : ''}`;
    });
    return { a: lines.join('\n'), refs: heads.map((p) => p.id).slice(0, 6) };
  },
  missing: () => {
    const gaps = chain.filter((e) => e.proof === 'missing');
    return gaps.length ? { a: `${t('cases.askMissingLead')}\n${gaps.map((e) => `— ${e.title}`).join('\n')}`, refs: gaps.map((e) => e.id).slice(0, 6) } : { a: t('cases.askNoGaps'), refs: [] };
  },
});

const stemsOf = (s) => (String(s || '').toLowerCase().match(/\p{L}{4,}/gu) || []).map((w) => w.slice(0, 5));
/** О каких листах речь в ответе: назван номер листа, имя участника или номер бумаги с её словом, либо почти всё название. */
export const mentioned = (text, chain, parties = []) => {
  const said = String(text || '').toLowerCase();
  const words = new Set(stemsOf(said));
  const has = (id) => new RegExp(`[\\[(,\\s]${id}[\\]),]`).test(said);
  const people = parties.filter((p) => { const own = stemsOf(p.name); return has(p.id) || (own.length > 0 && own.every((w) => words.has(w))); });
  const sheets = chain.filter((e) => {
    const own = [e.title, e.raw].filter(Boolean).map((x) => ({ w: stemsOf(x), n: x.match(/№\s*(\S+)/)?.[1]?.toLowerCase() }));
    return has(e.id) || own.some(({ w, n }) => (n ? said.includes(n) && w.some((x) => words.has(x)) : w.length > 1 && w.filter((x) => words.has(x)).length / w.length >= 0.75));
  });
  return [...sheets, ...people].map((x) => x.id);
};
