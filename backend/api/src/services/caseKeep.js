/**
 * Новый разбор дополняет доску, а не чертит её заново: то же звено и тот же участник сохраняют свой номер,
 * поэтому раскладка, свои нити и отметки остаются на месте. Новое получает номер, которого ещё не было, и метку added.
 * Сомневаемся, то ли это звено, — считаем новым: отметка на чужой нити хуже потерянного совпадения.
 */
const FORMS = /(^|[^\p{L}])(ооо|оао|зао|ао|чп|ип|сп|гуп|мчж|аж|хк|ятт|ок|mchj|aj|xk|yatt|llc|jsc|ltd|общество с ограниченной ответственностью|масъулияти чекланган жамият(?:и)?)(?=$|[^\p{L}])/giu;
const digits = (s) => String(s || '').match(/\d+/g) || [];
const flat = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]/gu, '');
const stems = (s) => new Set((String(s || '').toLowerCase().replace(/ё/g, 'е').match(/\p{L}{3,}/gu) || []).map((w) => w.slice(0, 5)));
const alike = (a, b) => {
  const [x, y] = [stems(a), stems(b)];
  const both = [...x].filter((w) => y.has(w)).length;
  return both ? both / (x.size + y.size - both) : 0;
};

const words = (name) => require('./matterService').sameScript(String(name || '').replace(FORMS, ' ')).match(/[\p{L}\p{N}]+/gu) || [];
/** Один и тот же участник: компания — по названию без формы и кавычек, человек — по фамилии и инициалам. Кириллица и латиница равны. */
const sameParty = (a, b) => {
  const person = (p) => p.kind === 'person';
  if (person(a) !== person(b)) return false;
  const [x, y] = [words(a.name || a.title), words(b.name || b.title)];
  if (!x.length || !y.length) return false;
  if (!person(a)) return x.join('') === y.join('');
  if (x[0] !== y[0]) return false;
  const rest = Math.min(x.length, y.length, 3);
  if (rest === 1) return x.length === y.length; // одна фамилия без инициалов: это может быть однофамилец
  return x.slice(1, rest).every((w, i) => (w.length > 1 && y[i + 1].length > 1 ? w === y[i + 1] : w[0] === y[i + 1][0]));
};

/** Насколько новое звено похоже на прежнее; 0 — точно не оно. */
const likeness = (was, now) => {
  if (Boolean(was.duty) !== Boolean(now.duty)) return 0;
  const [n1, n2] = [digits(was.title), digits(now.title)];
  if (n1.length && n2.length && !n1.some((n) => n2.includes(n))) return 0; // «Накладная № 187» и «№ 188»
  const [q1, q2] = [flat(was.quote), flat(now.quote)];
  const quoted = q1.length > 12 && q2.length > 12 && (q1.includes(q2) || q2.includes(q1));
  const sim = alike(was.title, now.title);
  if (quoted) return 3 + sim;
  if (was.date && now.date && was.date !== now.date) return 0;
  const named = was.id === now.id && sim > 0.3 ? 0.5 : 0; // модель сохранила номер, и название похоже
  if (was.date && was.date === now.date && (sim >= 0.25 || (was.source?.name && was.source.name === now.source?.name))) return 2 + sim + named;
  return sim >= 0.6 || named ? 1 + sim + named : 0;
};

/** Пары «прежнее → новое» от самых похожих; два почти равных кандидата — пары нет. */
const pairs = (before, after) => {
  const all = before.flatMap((was) => after.map((now) => ({ was, now, score: likeness(was, now) }))).filter((p) => p.score).sort((a, b) => b.score - a.score);
  const taken = new Set();
  const out = new Map(); // новый id → прежний id
  for (const p of all) {
    if (taken.has(p.was) || taken.has(p.now)) continue;
    const rival = all.find((o) => o !== p && (o.was === p.was) !== (o.now === p.now) && !taken.has(o.was) && !taken.has(o.now) && p.score - o.score < 0.1);
    if (rival) { taken.add(p.was); continue; }
    taken.add(p.was); taken.add(p.now);
    out.set(p.now.id, p.was.id);
  }
  return out;
};

const top = (list, letter) => Math.max(0, ...list.map((x) => (String(x).match(new RegExp(`^${letter}(\\d+)$`)) || [])[1] || 0).map(Number));

/** Одинаковые участники внутри одного разбора сливаются в первого. */
const mergeTwins = (parties) => {
  const alias = new Map();
  const list = [];
  for (const p of parties) {
    const twin = list.find((x) => sameParty(x, p));
    if (!twin) { list.push({ ...p, ties: [...(p.ties || [])] }); continue; }
    alias.set(p.id, twin.id);
    twin.ties.push(...(p.ties || []).filter((x) => !twin.ties.some((y) => y.to === x.to)));
    twin.role = twin.role || p.role;
  }
  return { list, alias };
};

/**
 * prev — прошлый разбор, next — новый (после сверки цитат), board — начерченное людьми, docs — документы, которые прочитал этот разбор.
 * Возвращает новый разбор с прежними номерами. Прежнее, что модель на этот раз не назвала, остаётся, если его тронул человек
 * или оно стоит на цитате из документа, который всё ещё в деле.
 */
const keepIds = (prev, next, board = {}, docs = []) => {
  const { list, alias } = mergeTwins(next.parties || []);
  const old = { chain: prev?.chain || [], parties: prev?.parties || [] };
  if (!old.chain.length) return renumber({ ...next, parties: list }, (id) => alias.get(id) || id);

  const refs = new Set([...(board.links || []), ...(board.marks || [])].flatMap((l) => [l.from, l.to]));
  const used = [...refs, ...old.chain.map((e) => e.id), ...old.parties.map((p) => p.id)];
  const seq = { e: Math.max(prev.seq?.e || 0, top(used, 'e')), p: Math.max(prev.seq?.p || 0, top(used, 'p')) };
  const map = pairs(old.chain, next.chain);
  next.chain.forEach((x) => { if (!map.has(x.id)) map.set(x.id, `e${seq.e += 1}`); });
  const taken = new Set();
  list.forEach((x) => {
    const was = old.parties.find((o) => !taken.has(o.id) && sameParty(o, x));
    if (was) taken.add(was.id);
    if (was?.own) Object.assign(x, was.own, { own: was.own }); // роль и сторону, названные человеком, новый разбор не меняет
    map.set(x.id, was ? was.id : `p${seq.p += 1}`);
  });
  const done = renumber({ ...next, parties: list }, (id) => map.get(alias.get(id) || id) || id);

  const at = new Date().toISOString();
  const was = new Map([...old.chain, ...old.parties].map((x) => [x.id, x]));
  const dated = (x) => { const added = was.has(x.id) ? was.get(x.id).added : at; return added ? { ...x, added } : x; };
  const have = new Set([...done.chain, ...done.parties].map((x) => x.id));
  const names = new Set(docs.map((d) => d.name));
  const chain = [...done.chain.map(dated), ...old.chain.filter((x) => !have.has(x.id) && (refs.has(x.id) || (x.proof === 'document' && names.has(x.source?.name))))];
  const nth = (x) => Number(x.id.slice(1)); // порядок участников прежний: модель каждый раз называет их вразброс
  const parties = [...done.parties.map(dated), ...old.parties.filter((x) => !have.has(x.id) && refs.has(x.id))].sort((a, b) => nth(a) - nth(b));
  const full = renumber({ ...done, chain: require('./caseChain').inOrder(chain), parties }, (id) => id); // нити прежних листов к тому, чего уже нет, убираем
  const read = new Set((prev.docs || []).map((d) => d.id));
  return { ...full, seq, grown: { at, n: [...chain, ...parties].filter((x) => x.added && !was.has(x.id)).length, docs: docs.filter((d) => !read.has(d.id)).map((d) => d.name) } };
};

/** Переводит номера листов, причин и связей; ссылку в никуда и повтор выбрасывает. */
const renumber = (a, to) => {
  const chain = a.chain.map((x) => ({ ...x, id: to(x.id), from: (x.from || []).map((f) => ({ ...f, id: to(f.id) })) }));
  const parties = a.parties.map((x) => ({ ...x, id: to(x.id), ties: (x.ties || []).map((f) => ({ ...f, to: to(f.to) })) }));
  const links = new Set(chain.map((x) => x.id));
  const all = new Set([...links, ...parties.map((x) => x.id)]);
  const once = (list, key, ok) => list.filter((x, i) => ok(x[key]) && list.findIndex((y) => y[key] === x[key]) === i);
  return {
    ...a,
    chain: chain.map((x) => ({ ...x, from: once(x.from, 'id', (id) => links.has(id) && id !== x.id) })),
    parties: parties.map((x) => ({ ...x, ties: once(x.ties, 'to', (id) => all.has(id) && id !== x.id) })),
  };
};

/**
 * Человек уже начертил этого участника сам, а теперь его нашёл разбор: остаётся один лист — участник разбора,
 * с ролью, стороной и пометкой человека, его нитями и его местом на доске.
 */
const foldSheets = (analysis, board = {}) => {
  const alias = new Map();
  const parties = (analysis.parties || []).map((p) => {
    const mine = (board.sheets || []).find((s) => ['person', 'company'].includes(s.kind) && !alias.has(s.id) && sameParty(s, p));
    if (!mine) return p;
    alias.set(mine.id, p.id);
    const own = { ...(mine.role && { role: mine.role }), ...(mine.side && { side: mine.side }), ...(mine.text && { text: mine.text }) };
    return { ...p, ...own, own };
  });
  if (!alias.size) return { analysis, board };
  const to = (id) => alias.get(id) || id;
  const pos = Object.fromEntries(Object.entries(board.pos || {}).map(([id, at]) => [to(id), at]));
  const links = (board.links || []).map((l) => ({ ...l, from: to(l.from), to: to(l.to) }));
  return {
    analysis: { ...analysis, parties },
    board: { ...board, rev: Number(board.rev || 0) + 1, sheets: board.sheets.filter((s) => !alias.has(s.id)), links, ...(board.pos && { pos }) },
  };
};

module.exports = { foldSheets, keepIds, sameParty };
