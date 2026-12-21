/**
 * Доска дела: листы и нити, которые юрист и клиент чертят сами поверх цепочки ИИ.
 * Хранится отдельно от analysis, чтобы новый разбор ИИ не стёр начерченное.
 * { rev, sheets: [{ id, title, text, by }], links: [{ from, to, by }], marks: [{ from, to, ok, by }] }
 * marks — отметки юриста на нитях ИИ: ok true «связь верна», false «связь неверна» (нить убирается с доски).
 */
const LIMIT = { sheets: 60, links: 200, title: 120, text: 1000 };
const ID = /^u[a-z0-9]{1,24}$/;
const fail = (status, message) => Object.assign(new Error(message), { status, statusCode: status });
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Проверяет присланную доску против цепочки дела. Чужие поля выбрасывает; нить — только между существующими листами. */
const clean = (body, chain = [], parties = []) => {
  const sheetsIn = Array.isArray(body?.sheets) ? body.sheets : [];
  const linksIn = Array.isArray(body?.links) ? body.links : [];
  const marksIn = Array.isArray(body?.marks) ? body.marks : [];
  if (sheetsIn.length > LIMIT.sheets || linksIn.length > LIMIT.links || marksIn.length > LIMIT.links) throw fail(400, 'Слишком много листов или нитей');
  const sheets = [];
  const ids = new Set([...chain.map((e) => e.id), ...parties.map((p) => p.id)]);
  for (const s of sheetsIn) {
    const title = str(s?.title, LIMIT.title);
    if (!ID.test(s?.id || '') || ids.has(s.id) || !title) throw fail(400, 'Неверный лист на доске');
    ids.add(s.id);
    const kind = ['person', 'company'].includes(s.kind) ? s.kind : 'event'; // человек и компания встают в столбец «Кто участвует»
    sheets.push({ id: s.id, kind, title, text: str(s.text, LIMIT.text), ...(kind !== 'event' && { role: str(s.role, 80), side: ['ours', 'theirs'].includes(s.side) ? s.side : 'neutral' }), by: s.by === 'client' ? 'client' : 'lawyer' });
  }
  const seen = new Set();
  const links = [];
  for (const l of linksIn) {
    const key = `${l?.from}>${l?.to}`;
    if (!ids.has(l?.from) || !ids.has(l?.to) || l.from === l.to) throw fail(400, 'Нить ведёт к листу, которого нет');
    if (!seen.has(key)) { seen.add(key); links.push({ from: l.from, to: l.to, by: l.by === 'client' ? 'client' : 'lawyer' }); }
  }
  // Отметить можно только нить, которую провёл ИИ; одна отметка на нить, последняя побеждает
  const ai = new Set(chain.flatMap((e) => (e.from || []).map((f) => `${f.id}>${e.id}`)));
  const marks = new Map();
  for (const m of marksIn) {
    const key = `${m?.from}>${m?.to}`;
    if (!ai.has(key) || typeof m.ok !== 'boolean') throw fail(400, 'Отметка на нити, которой нет');
    marks.set(key, { from: m.from, to: m.to, ok: m.ok });
  }
  return { sheets, links, marks: [...marks.values()] };
};

/** Сохраняет доску; rev не совпал — кто-то начертил раньше, отдаём 409, чтобы не затереть чужое. */
const save = async (item, body, by) => {
  const now = item.board || {};
  if (Number(body?.rev || 0) !== Number(now.rev || 0)) throw fail(409, 'Доску только что изменили. Обновите страницу.');
  const { sheets, links, marks } = clean(body, item.analysis?.chain || [], item.analysis?.parties || []);
  // Подпись «кто начертил» ставит сервер: новое — от того, кто сохраняет, старое сохраняет свою подпись
  const prev = new Map((now.sheets || []).map((s) => [s.id, s.by]));
  const prevLinks = new Map((now.links || []).map((l) => [`${l.from}>${l.to}`, l.by]));
  const board = {
    rev: Number(now.rev || 0) + 1,
    sheets: sheets.map((s) => ({ ...s, by: prev.get(s.id) || by })),
    links: links.map((l) => ({ ...l, by: prevLinks.get(`${l.from}>${l.to}`) || by })),
    // Отметка, которую не меняли, хранит подпись того, кто её поставил
    marks: marks.map((m) => { const was = (now.marks || []).find((x) => x.from === m.from && x.to === m.to && x.ok === m.ok); return { ...m, by: was?.by || by }; }),
  };
  await item.update({ board });
  return board;
};

module.exports = { clean, save, LIMIT };
