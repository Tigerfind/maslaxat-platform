import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from '../../i18n';
import { canLink, fallOf, kinOf, partiesOf, stepsOf, withBoard } from './chainLinks';
import { PROOF_COLOR } from './caseUi';
import ChainIcon from './chainIcons';
import ChainArt, { artOf, partOf } from './chainArt';
import CaseAsk from './CaseAsk';

const KNOT_X = 30;
const KNOT_Y = 12;
const VIEWS = ['all', 'duty', 'missing'];
const SHAPES = ['thread', 'board'];
const SHAPE_KEY = 'chain-shape';
// Доска не помещается на телефоне: там всегда нить
const wide = () => !window.matchMedia || window.matchMedia('(min-width: 760px)').matches;

/**
 * Цепочка дела: что случилось, откуда это известно, что из чего вытекает и кто кому из-за этого должен.
 * Нить сплошная там, где есть документ, пунктирная — где только слова, и рвётся там, где бумаги нет.
 * Нажатие на звено проводит дуги к его причинам и следствиям, остальное уходит в тень.
 */
const EMPTY = { rev: 0, sheets: [], links: [], marks: [] };
const newId = () => `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const SIDES = ['ours', 'theirs', 'neutral'];
const KINDS = ['corp', 'party', 'money', 'demand', 'object', 'miss', 'base'];
const FORM = /^(ООО|АО|ЧП|ИП|СП|ГУП|MChJ|AJ|XK|YaTT|LLC|JSC)\s+/i;
const ESSENCE = 10; // больше листов — сначала только суть дела, остальное раскрывает «+N»
// На чём стоит конец нити: найденная цитата из документа — good; скан, вывод ИИ без цитаты, слова клиента — warn; бумаги нет — bad
const SURE = { document: 'good', drawn: 'good', missing: 'bad' };
const worst = (a, b) => (a === 'bad' || b === 'bad' ? 'bad' : a === 'warn' || b === 'warn' ? 'warn' : 'good');
const zoomIn = (z, f) => Math.min(1.4, Math.max(0.5, Math.round(z * f * 100) / 100));

const CaseChain = ({ chain: base, parties: partiesIn, title = '', onAttach, loadPdf, defaultShape = 'thread', board: drawnIn, onBoardSave, onAsk, lead }) => {
  const { t } = useTranslation();
  // Начерченное людьми: свои листы и нити поверх цепочки ИИ (сохраняет onBoardSave)
  const [drawn, setDrawn] = useState(() => ({ ...EMPTY, ...drawnIn }));
  const [pick, setPick] = useState(null); // лист, от которого тянем нить: ждём, куда нажмут
  const [draft, setDraft] = useState(null); // { from } — форма своего листа открыта
  const [undo, setUndo] = useState(null);
  const [what, setWhat] = useState(null); // «А если её не примут?» — какую бумагу убрали
  const chain = useMemo(() => withBoard(base, drawn), [base, drawn]);
  const who = useMemo(() => partiesOf(partiesIn, drawn, chain), [partiesIn, drawn, chain]);
  const canDraw = Boolean(onBoardSave);
  const [view, setView] = useState('all');
  const [open, setOpen] = useState(null);
  const [arcs, setArcs] = useState([]);
  const [saving, setSaving] = useState(false);
  const list = useRef(null);
  const board = useRef(null);
  const [picked, setPicked] = useState(() => { try { return SHAPES.includes(localStorage.getItem(SHAPE_KEY)) ? localStorage.getItem(SHAPE_KEY) : defaultShape; } catch { return defaultShape; } });
  const [roomy, setRoomy] = useState(wide);
  useEffect(() => {
    const m = window.matchMedia?.('(min-width: 760px)');
    if (!m?.addEventListener) return undefined;
    const on = () => setRoomy(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  const shape = roomy ? picked : 'thread';
  useEffect(() => {
    if (!open && !pick && !draft && !what) return undefined;
    // Esc снимает сначала начатое черчение, потом выделение
    const esc = (x) => { if (x.key !== 'Escape') return; if (pick) setPick(null); else if (draft) setDraft(null); else if (what) setWhat(null); else setOpen(null); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open, pick, draft, what]);
  const commit = async (next, { undoable = false } = {}) => {
    const before = drawn;
    next = { marks: before.marks || [], ...next };
    setDrawn({ ...next, rev: before.rev });
    setUndo(undoable ? before : null);
    try {
      setDrawn({ ...EMPTY, ...(await onBoardSave({ rev: before.rev, sheets: next.sheets, links: next.links, marks: next.marks })) });
    } catch (err) {
      setDrawn(before);
      setUndo(null);
      toast.error(err?.response?.data?.error || t('cases.boardSaveError'));
    }
  };
  const addSheet = (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const kind = f.get('kind') || 'event';
    const sheet = { id: newId(), kind, title: String(f.get('title')).trim(), text: String(f.get('text') || '').trim(), ...(kind !== 'event' && { role: String(f.get('role') || '').trim(), side: f.get('side') }) };
    if (!sheet.title) return;
    const link = draft.from && (kind === 'event' ? { from: draft.from, to: sheet.id } : { from: sheet.id, to: draft.from });
    commit({ sheets: [...drawn.sheets, sheet], links: link ? [...drawn.links, link] : drawn.links });
    setDraft(null);
    setOpen(sheet.id);
  };
  const tie = (to) => {
    const party = who.byId.has(pick) || who.byId.has(to);
    const ok = party ? pick !== to && !who.byId.get(who.byId.has(pick) ? pick : to).ties.some((x) => x.to === (who.byId.has(pick) ? to : pick)) : canLink(chain, pick, to);
    if (!ok) { toast.info(t('cases.boardNoLoop')); return; }
    commit({ sheets: drawn.sheets, links: [...drawn.links, { from: pick, to }] });
    setPick(null);
    setOpen(to);
  };
  const dropSheet = (id) => { commit({ sheets: drawn.sheets.filter((x) => x.id !== id), links: drawn.links.filter((l) => l.from !== id && l.to !== id) }, { undoable: true }); setOpen(null); };
  // Отметка юриста на нити ИИ: true — связь верна, false — неверна (нить уходит, «Вернуть» отменяет), null — снять отметку
  const mark = (from, to, ok) => commit({ sheets: drawn.sheets, links: drawn.links, marks: [...(drawn.marks || []).filter((m) => !(m.from === from && m.to === to)), ...(ok === null ? [] : [{ from, to, ok }])] }, { undoable: ok === false });
  const dropLink = (from, to) => commit({ sheets: drawn.sheets, links: drawn.links.filter((l) => !(l.from === from && l.to === to)) }, { undoable: true });
  const nameOf = (id) => byId[id]?.title || who.byId.get(id)?.name || '';
  // Открыт участник — светятся его звенья и люди; открыто звено — его участники
  const near = useMemo(() => {
    const set = new Set();
    if (!open) return set;
    const own = who.byId.get(open);
    const members = own ? who.all.filter((p) => who.inside.get(p.id)?.to === open) : [];
    if (own) [own, ...members].forEach((p) => { set.add(p.id); p.ties.forEach((x) => set.add(x.to)); });
    else who.all.forEach((p) => { if (p.ties.some((x) => x.to === open)) { set.add(p.id); const c = who.inside.get(p.id); if (c) set.add(c.to); } });
    set.delete(open);
    return set;
  }, [open, who]);
  const proofText = (e) => t(e.proof === 'drawn' ? `cases.drawnBy_${e.by || 'lawyer'}` : `cases.proof_${e.proof}`);
  const pickShape = (v) => { setPicked(v); setOpen(null); try { localStorage.setItem(SHAPE_KEY, v); } catch { /* приватный режим */ } };
  const steps = useMemo(() => stepsOf(chain), [chain]);
  const [threads, setThreads] = useState([]);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState(() => new Set()); // виды нитей, выключенные в подписи цветов
  const [reveal, setReveal] = useState(() => new Set()); // раскрытое «+N»
  const [full, setFull] = useState(false);
  const [check, setCheck] = useState(false);
  const wrap = useRef(null);

  const byId = useMemo(() => Object.fromEntries(chain.map((e) => [e.id, e])), [chain]);
  const kin = useMemo(() => open && kinOf(chain, open), [chain, open]);
  const counts = { all: chain.length, duty: chain.filter((e) => e.duty).length, missing: chain.filter((e) => e.proof === 'missing').length };
  // Открытое звено тянет за собой родню, даже если выбран только один вид звеньев
  const shown = chain.filter((e) => view === 'all' || (view === 'duty' ? e.duty : e.proof === 'missing') || e.id === open || kin?.up.has(e.id) || kin?.down.has(e.id));
  // Суть дела: в каждом шаге два самых связанных листа, плюс то, чего нет, и начерченное людьми
  const essence = useMemo(() => {
    if (chain.length <= ESSENCE) return null;
    const deg = {};
    chain.forEach((e) => e.from.forEach((f) => { deg[e.id] = (deg[e.id] || 0) + 1; deg[f.id] = (deg[f.id] || 0) + 1; }));
    const byStep = {};
    chain.forEach((e) => { (byStep[steps.get(e.id) || 0] = byStep[steps.get(e.id) || 0] || []).push(e); });
    return new Set(Object.values(byStep).flatMap((col) => [...col].sort((a, b) => (deg[b.id] || 0) - (deg[a.id] || 0)).filter((e, i) => i < 2 || e.proof === 'missing' || e.proof === 'drawn')).map((e) => e.id));
  }, [chain, steps]);
  const visible = (id) => !essence || full || what || view !== 'all' || essence.has(id) || reveal.has(id) || id === open;
  const near1 = (id) => [...(byId[id]?.from || []).map((f) => f.id), ...chain.filter((x) => x.from.some((f) => f.id === id)).map((x) => x.id)];
  const hidden = (id) => near1(id).filter((x) => !visible(x));
  const hiddenCount = essence && !full && view === 'all' ? chain.filter((e) => !visible(e.id)).length : 0;

  useLayoutEffect(() => {
    const draw = () => {
      const y = (id) => { const li = list.current?.querySelector(`[data-link="${id}"]`); return li ? li.offsetTop + KNOT_Y : null; };
      setArcs((kin?.links || []).map(([a, b]) => ({ key: `${a}-${b}`, up: kin.up.has(a), from: y(a), to: y(b) })).filter((l) => l.from !== null && l.to !== null));
    };
    draw();
    if (!open || !window.ResizeObserver || !list.current) return undefined;
    const watch = new ResizeObserver(draw);
    watch.observe(list.current);
    return () => watch.disconnect();
  }, [kin, open, view]);

  // Вид нити по смыслу: кто за кем стоит, сторона, деньги, требование, возражение, бумаги нет
  const kindOf = (from, to) => {
    if (who.byId.has(from) || who.byId.has(to)) return who.byId.has(from) && who.byId.has(to) ? 'corp' : 'party';
    const b = byId[to];
    if (b?.proof === 'missing' || byId[from]?.proof === 'missing') return 'miss';
    if (artOf(b) === 'reply') return 'object';
    return ['base', 'base', 'money', 'demand', 'demand'][partOf(b)];
  };
  const endOf = (id) => {
    const p = who.byId.get(id);
    if (p) return p.seen === false ? ['warn', 'unseen'] : ['good'];
    const proof = byId[id]?.proof;
    return [SURE[proof] || 'warn', proof];
  };
  const sureOf = (a, b) => {
    const f = byId[b]?.from.find((x) => x.id === a);
    const ends = worst(endOf(a)[0], endOf(b)[0]);
    // Подтверждённая юристом или начерченная рукой нить зелёная, если на концах есть бумага
    return f && (f.ok || f.drawn) && ends !== 'bad' ? 'good' : ends;
  };
  // Все нити дела по данным (не по тому, что сейчас раскрыто): для счёта и списка «проверьте»
  const allLinks = useMemo(() => [
    ...chain.flatMap((e) => e.from.map((f) => [f.id, e.id])),
    ...who.all.flatMap((p) => p.ties.filter((x) => byId[x.to] || who.byId.has(x.to)).map((x) => [p.id, x.to])),
  ], [chain, who, byId]);
  useLayoutEffect(() => {
    if (shape !== 'board') return undefined;
    const draw = () => {
      const root = board.current;
      if (!root) return;
      const o = root.getBoundingClientRect();
      // Нить цепляется за рисунок, не за подпись; масштаб доски убираем из координат
      const box = (id) => { const el = root.querySelector(`[data-link="${id}"]`); if (!el) return null; const r = (el.querySelector('.chain-pic') || el).getBoundingClientRect(); const all = el.getBoundingClientRect(); return { bb: (all.bottom - o.top) / zoom, l: (r.left - o.left) / zoom, r: (r.right - o.left) / zoom, y: (r.top - o.top + r.height / 2) / zoom, t: (r.top - o.top) / zoom, b: (r.bottom - o.top) / zoom }; };
      const lit = new Set((kin?.links || []).map(([a, b]) => `${a}-${b}`));
      const thread = (from, to, more) => {
        let a = box(from); let b = box(to);
        if (!a || !b) return null;
        if (b.r < a.l) [a, b] = [b, a];
        if (b.l <= a.r) {
          // Один столбец (холдинг над своей компанией): нить сверху вниз
          const [u, w] = a.y < b.y ? [a, b] : [b, a];
          const x = (u.l + u.r) / 2;
          return { key: `${from}-${to}`, kind: kindOf(from, to), sure: sureOf(from, to), d: `M${x} ${u.bb + 4} L${x} ${w.t}`, x: x + 10, y: (u.bb + w.t) / 2, start: true, room: 999, ends: [from, to], ...more };
        }
        const m = (a.r + b.l) / 2;
        // Нить через лист в том же ряду идёт дугой сверху, чтобы не лечь на соседние
        if (Math.abs(a.y - b.y) < 8 && b.l - a.r > 260) {
          const top = Math.min(a.y, b.y) - 64;
          return { key: `${from}-${to}`, kind: kindOf(from, to), sure: sureOf(from, to), d: `M${a.r - 8} ${a.y - 22} C${a.r + 40} ${top}, ${b.l - 40} ${top}, ${b.l + 8} ${b.y - 22}`, x: m, y: top + 10, room: b.l - a.r, ends: [from, to], ...more };
        }
        return { key: `${from}-${to}`, kind: kindOf(from, to), sure: sureOf(from, to), d: `M${a.r} ${a.y} C${m} ${a.y}, ${m} ${b.y}, ${b.l} ${b.y}`, x: m, y: (a.y + b.y) / 2 - 7, room: b.l - a.r, ends: [from, to], ...more };
      };
      setThreads(chain.flatMap((e) => e.from.map((f) => thread(f.id, e.id, { lit: lit.has(`${f.id}-${e.id}`), loose: e.proof === 'words', drawn: f.drawn, label: f.why })))
        // Человек → бумага (подписала, выдал) — нить второго ряда: видна, только когда открыт человек или бумага
        .concat(who.all.flatMap((p) => p.ties.filter((x) => (byId[x.to] && (p.kind !== 'person' || open === p.id || open === x.to)) || who.byId.has(x.to)).map((x) => thread(p.id, x.to, { lit: open === p.id || open === x.to || who.inside.get(p.id)?.to === open, drawn: x.drawn, label: x.label }))))
        .filter(Boolean));
    };
    draw();
    if (!window.ResizeObserver || !board.current) return undefined; // пустая доска: поля ещё нет
    const watch = new ResizeObserver(draw);
    watch.observe(board.current);
    return () => watch.disconnect();
  }, [shape, kin, view, chain, byId, who, open, zoom, reveal, full, check]);
  // Ctrl + колесо — масштаб; доску можно тянуть мышью за пустое место
  useEffect(() => {
    const el = wrap.current;
    if (shape !== 'board' || !el) return undefined;
    const wheel = (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); setZoom((z) => zoomIn(z, Math.exp(-e.deltaY * 0.003))); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [shape, chain.length > 0]); // первое поле появляется с первым листом
  const grab = (e) => {
    if (e.button !== 0 || e.target.closest('button, a, input, textarea, select')) return;
    const el = wrap.current; const x0 = e.clientX; const s0 = el.scrollLeft;
    const move = (m) => { el.scrollLeft = s0 - (m.clientX - x0); };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); el.removeAttribute('data-grab'); };
    el.setAttribute('data-grab', '');
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };

  const go = (id) => {
    setOpen(id);
    setReveal((r) => (r.has(id) ? r : new Set(r).add(id)));
    const where = shape === 'board' ? board : list;
    requestAnimationFrame(() => where.current?.querySelector(`[data-link="${id}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  };
  const fall = useMemo(() => what && byId[what] && fallOf(chain, what), [chain, byId, what]);
  const fallRole = (id) => (!fall ? undefined : id === what ? 'out' : fall.gone.has(id) ? 'gone' : fall.held.some((e) => e.id === id) ? 'held' : undefined);
  const roleOf = (id) => (id === open ? 'here' : kin?.up.has(id) ? 'up' : kin?.down.has(id) || near.has(id) ? 'down' : open ? 'far' : undefined);
  const more = (e) => {
    const next = chain.filter((x) => x.from.some((f) => f.id === e.id));
    return (
      <div className="chain-more">
        {e.text && <p>{e.text}</p>}
        {e.from.map((f) => <p key={f.id} className="chain-why">{t('cases.follows')} <button type="button" className="chain-link" onClick={() => go(f.id)}>{byId[f.id].title}</button>{f.why && `: ${f.why}`}{f.drawn && canDraw && <> · <button type="button" className="chain-link chain-quiet" onClick={() => dropLink(f.id, e.id)}>{t('cases.boardDropLink')}</button></>}
          {!f.drawn && f.ok && <> · <span className="chain-ok">{t(`cases.markedBy_${f.ok}`)}</span>{canDraw && <> · <button type="button" className="chain-link chain-quiet" onClick={() => mark(f.id, e.id, null)}>{t('cases.markUndo')}</button></>}</>}
          {!f.drawn && !f.ok && canDraw && <> · <button type="button" className="chain-link" onClick={() => mark(f.id, e.id, true)}>{t('cases.markOk')}</button> · <button type="button" className="chain-link chain-quiet" onClick={() => mark(f.id, e.id, false)}>{t('cases.markNo')}</button></>}</p>)}
        {next.map((x) => <p key={x.id} className="chain-why">{t('cases.leadsTo')} <button type="button" className="chain-link" onClick={() => go(x.id)}>{x.title}</button></p>)}
        {whoOf(e).length > 0 && <p className="chain-why">{t('cases.whoHere')} {whoOf(e).map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<button type="button" className="chain-link" onClick={() => go(p.id)}>{p.name}</button>{p.ties.find((x) => x.to === e.id)?.label && ` (${p.ties.find((x) => x.to === e.id).label})`}</React.Fragment>)}</p>}
        {e.quote && <blockquote>«{e.quote}»</blockquote>}
      </div>
    );
  };
  const placeOf = (e) => e.source && [e.source.name, e.source.page && t('cases.page', { n: e.source.page })].filter(Boolean).join(', ');
  const proofOf = (e) => (
    <div className="chain-proof"><span>{proofText(e)}</span>{placeOf(e) && `: ${placeOf(e)}`}
      {e.proof === 'missing' && onAttach && <button type="button" className="chain-link" onClick={onAttach}>{t('cases.attachHere')}</button>}
    </div>
  );
  const head = (e) => (
    <>
      {(e.date || e.duty?.due) && <span className="chain-date">{e.duty?.due ? t('cases.dutyDue', { due: e.duty.due }) : e.date}</span>}
      <span className="chain-title"><ChainIcon item={e} />{e.title}</span>
      {e.duty && <span className="chain-duty">{[e.duty.who, e.duty.to].filter(Boolean).join(' → ')} <b data-state={e.duty.state}>{t(`cases.duty_${e.duty.state}`)}</b></span>}
    </>
  );
  const cols = [];
  shown.filter((e) => shape !== 'board' || visible(e.id)).forEach((e) => { const n = Math.max(0, steps.get(e.id) || 0); (cols[n] = cols[n] || []).push(e); });
  // Раздел столбца: договор → исполнение → претензия → суд; назад по разделам доска не идёт
  let part = 0;
  const parts = cols.map((col) => (col ? (part = Math.max(part, ...col.map(partOf))) : null));
  const toneOf = (x) => (who.byId.has(x.id) ? x.side || 'neutral' : x.proof === 'missing' ? 'miss' : x.proof === 'drawn' ? 'drawn' : artOf(x) === 'reply' ? 'object' : partOf(x) === 2 ? 'money' : 'doc');
  const tagOf = (x) => {
    const art = artOf(x);
    if (x.kind === 'person') return x.role || t('cases.art_person');
    if (art === 'holding' || art === 'court') return t(`cases.art_${art}`);
    if (who.byId.has(x.id)) return [FORM.exec(x.name)?.[1] || t(`cases.art_${art}`), x.side && x.side !== 'neutral' && t(`cases.tagSide_${x.side}`)].filter(Boolean).join(' · ');
    return t(x.proof === 'missing' ? 'cases.art_missing' : `cases.art_${art}`);
  };
  const nameOf2 = (x, tag) => {
    if (who.byId.has(x.id)) return x.name.replace(FORM, '').replace(/^(холдинг|группа компаний|holding)\s+/i, '').replace(/^«([^«»]+)»$/, '$1');
    const [first, ...rest] = (x.title || '').split(' ');
    return rest.length && first.toLowerCase().slice(0, 5) === tag.toLowerCase().slice(0, 5) ? rest.join(' ') : x.title;
  };
  const node = (x) => {
    const tag = tagOf(x);
    const more = hidden(x.id);
    const party = who.byId.has(x.id);
    const sub = party ? !x.seen && t('cases.whoCheck') : x.duty ? t('cases.dutyDue', { due: x.duty.due || '—' }) : x.date;
    return (
      <div key={x.id} className={`chain-node chain-tone-${toneOf(x)}`}>
        <button type="button" data-link={x.id} data-role={roleOf(x.id)} data-fall={fallRole(x.id)} className={`chain-sheet${x.by || x.proof === 'drawn' ? ' chain-drawn' : ''}`} aria-expanded={x.id === open} title={party ? undefined : proofText(x)}
          onClick={() => { setWhat(null); if (pick) tie(x.id); else setOpen(x.id === open ? null : x.id); }}>
          <span className="chain-pic"><ChainArt item={x} /></span>
          <span className="chain-tag">{tag}</span>
          <span className="chain-name">{nameOf2(x, tag)}</span>
          {sub && <span className={`chain-sub${party ? ' chain-unsure' : ''}`}>{sub}</span>}
          {x.duty && <span className="chain-sub"><b data-state={x.duty.state}>{t(`cases.duty_${x.duty.state}`)}</b></span>}
          {!party && !['document', 'missing'].includes(x.proof) && <span className="chain-sub chain-proof-word">{proofText(x)}</span>}
        </button>
        {more.length > 0 && <button type="button" className="chain-plus" aria-label={t('cases.boardMore', { n: more.length })} title={t('cases.boardMore', { n: more.length })} onClick={() => setReveal((r) => new Set([...r, ...more]))}>+{more.length}</button>}
      </div>
    );
  };
  const opened = open && byId[open];
  const party = open && who.byId.get(open);
  const partyMore = (p) => (
    <div className="chain-board-more">
      <div className="chain-title">{p.name}</div>
      <p className="chain-why">{[p.role, t(`cases.side_${p.side || 'neutral'}`)].filter(Boolean).join(' · ')}</p>
      {p.text && <p>{p.text}</p>}
      {who.all.filter((m) => who.inside.get(m.id)?.to === p.id).map((m) => <p key={m.id} className="chain-why"><button type="button" className="chain-link" onClick={() => go(m.id)}>{m.name}</button>: {who.inside.get(m.id).label || m.role}</p>)}
      {p.ties.map((x) => (
        <p key={x.to} className="chain-why">{x.label ? `${x.label}: ` : `${t('cases.whoTied')} `}<button type="button" className="chain-link" onClick={() => go(x.to)}>{nameOf(x.to)}</button>
          {x.drawn && canDraw && <> · <button type="button" className="chain-link chain-quiet" onClick={() => dropLink(x.from, x.from === p.id ? x.to : p.id)}>{t('cases.boardDropLink')}</button></>}</p>
      ))}
      {!p.seen && <p className="chain-why chain-unsure">{t('cases.whoCheckLong')}</p>}
      {p.by && <div className="chain-proof"><span>{t(`cases.drawnBy_${p.by}`)}</span></div>}
      {canDraw && (
        <div className="chain-draw">
          <button type="button" className="chain-link" onClick={() => setPick(p.id)}>{t('cases.boardTie')}</button>
          {p.by && <button type="button" className="chain-link chain-quiet" onClick={() => dropSheet(p.id)}>{t('cases.boardDropSheet')}</button>}
        </div>
      )}
    </div>
  );
  const whoOf = (e) => who.all.filter((p) => p.ties.some((x) => x.to === e.id));
  const save = async () => {
    setSaving(true);
    try {
      const url = URL.createObjectURL(await loadPdf());
      Object.assign(document.createElement('a'), { href: url, download: `${[t('cases.chain'), title].filter(Boolean).join(' — ')}.pdf` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error(t('cases.chainPdfError')); } finally { setSaving(false); }
  };
  const bend = ({ from, to }) => `M${KNOT_X} ${from} C${KNOT_X - Math.min(26, 10 + Math.abs(to - from) / 14)} ${from}, ${KNOT_X - Math.min(26, 10 + Math.abs(to - from) / 14)} ${to}, ${KNOT_X} ${to}`;

  return (
    <div>
      <div className="chain-bar">
        <div role="group" aria-label={t('cases.chain')}>
          {VIEWS.filter((v) => v === 'all' || counts[v]).map((v) => (
            <button key={v} type="button" className="chain-view" aria-pressed={view === v} onClick={() => { setView(v); setOpen(null); }}>{t(`cases.chain_${v}`)} <span>{counts[v]}</span></button>
          ))}
          {roomy && <span className="chain-shapes" role="group">{SHAPES.map((v) => <button key={v} type="button" className="chain-view" aria-pressed={shape === v} onClick={() => pickShape(v)}>{t(`cases.chain_${v}`)}</button>)}</span>}
        </div>
        {canDraw && shape === 'board' && <button type="button" className="chain-link" onClick={() => { setPick(null); setDraft({ from: null }); }}>{t('cases.boardAddSheet')}</button>}
        {loadPdf && <button type="button" className="chain-link" disabled={saving} onClick={save}>{t(saving ? 'cases.chainPdfWait' : 'cases.chainPdf')}</button>}
      </div>
      <p className="chain-note" aria-live="polite">
        {pick ? <>{t('cases.boardPickHint', { title: byId[pick]?.title })} <button type="button" className="chain-link" onClick={() => setPick(null)}>{t('common.cancel')}</button></>
          : undo ? <>{t('cases.boardRemoved')} <button type="button" className="chain-link" onClick={() => commit(undo)}>{t('cases.boardUndo')}</button></>
            : chain.length ? t(shape === 'board' ? 'cases.chainBoardHint' : 'cases.chainHint') : null}
      </p>

      <div className={onAsk ? 'chain-desk' : undefined}>
      <div className="chain-desk-main">
      {lead}
      {shape === 'board' ? (
        <>
          {/* пустая доска (своя доска юриста по делу без разбора elex): первый лист кладут прямо сюда */}
          {!chain.length && canDraw && !draft && <button type="button" className="chain-empty" onClick={() => setDraft({ from: null })}><span>{t('cases.boardAddSheet')}</span>{t('cases.boardEmptyHint')}</button>}
          {chain.length > 0 && <div className="chain-board-wrap" ref={wrap} onPointerDown={grab}>
            <div className="chain-board" ref={board} style={zoom === 1 ? undefined : { zoom }} data-check={check ? '' : undefined} data-what={fall ? '' : undefined} data-open={open && !pick && !fall ? '' : undefined} data-pick={pick ? '' : undefined}>
              <svg className="chain-threads" aria-hidden="true">
                {threads.filter((l) => check || !off.has(l.kind)).map((l) => <path key={`${open}-${l.key}`} pathLength={check || fall || ['object', 'miss'].includes(l.kind) ? undefined : 1} d={l.d} data-kind={l.kind} data-sure={check ? l.sure : undefined} className={[l.lit && 'lit', l.loose && 'loose', l.drawn && 'drawn', l.party && 'party', fall && l.ends.every((id) => id === what || fall.gone.has(id)) && 'gone'].filter(Boolean).join(' ') || undefined} />)}
              </svg>
              {(() => {
                const orgs = SIDES.flatMap((side) => who.all.filter((p) => p.kind !== 'person' && (p.side || 'neutral') === side));
                const rank = (p) => { const c = who.inside.get(p.id)?.to; const i = orgs.findIndex((o) => o.id === c); return i < 0 ? orgs.length : i; };
                const people = who.all.filter((p) => p.kind === 'person');
                if (!who.all.length) return null;
                // Строка на компанию: слева её люди, справа она сама — нити короткие и не путаются
                const rows = [...orgs.map((o) => [people.filter((p) => rank(p) === orgs.indexOf(o)), o]), ...(people.some((p) => rank(p) === orgs.length) ? [[people.filter((p) => rank(p) === orgs.length), null]] : [])];
                return (
                  <div className={`chain-col chain-who${people.length ? ' chain-who-two' : ''}`}>
                    <div className="chain-col-h">{t('cases.part_parties')}</div>
                    {rows.map(([men, org], i) => (
                      <div key={org?.id || `r${i}`} className="chain-who-row">
                        {people.length > 0 && <div className="chain-who-men">{men.map(node)}</div>}
                        {org ? node(org) : <div />}
                      </div>
                    ))}
                  </div>
                );
              })()}
              {cols.map((col, i) => col && (
                <div key={i} className={`chain-col${parts.slice(0, i).filter((x) => x !== null).pop() !== parts[i] ? ' chain-part-start' : ''}`}>
                  <div className="chain-col-h">{parts.slice(0, i).filter((x) => x !== null).pop() !== parts[i] && t(`cases.part_${parts[i]}`)}</div>
                  {col.map(node)}
                </div>
              ))}
              <svg className="chain-threads chain-labels" aria-hidden="true">
                {threads.filter((l) => l.label && (check ? !open : !off.has(l.kind)) && (open ? l.lit && (l.ends.includes(open) || who.inside.get(l.ends[0])?.to === open) : threads.length <= 18) && l.label.length * 6.2 < l.room - 8).map((l) => <text key={`t-${open}-${l.key}`} x={l.x} y={l.y} textAnchor={l.start ? 'start' : 'middle'} dominantBaseline="middle">{l.label}</text>)}
              </svg>
            </div>
          </div>}
          {chain.length > 0 && <div className="chain-legend">
            <button type="button" className="chain-link" aria-pressed={check} onClick={() => { setCheck(!check); setOpen(null); if (!check) setFull(true); }}>{t(check ? 'cases.boardCheckDone' : 'cases.boardCheck')}</button>
            {check ? ['good', 'warn', 'bad'].map((k) => <span key={k} className="chain-sure" data-sure={k}><i />{t(`cases.sure_${k}`)} <b>{allLinks.filter(([a, b]) => sureOf(a, b) === k).length}</b></span>) : KINDS.filter((k) => threads.some((l) => l.kind === k)).map((k) => (
              <button key={k} type="button" className="chain-link chain-quiet" data-kind={k} aria-pressed={!off.has(k)} onClick={() => setOff((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; })}><i />{t(`cases.thread_${k}`)}</button>
            ))}
            {!check && hiddenCount > 0 && <button type="button" className="chain-link" onClick={() => setFull(true)}>{t('cases.boardShowAll', { n: hiddenCount })}</button>}
            <span className="chain-zoom" role="group" aria-label={t('cases.boardZoom')}>
              <button type="button" onClick={() => setZoom((z) => zoomIn(z, 1 / 1.15))} aria-label={t('cases.boardZoomOut')}>−</button>
              <button type="button" onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
              <button type="button" onClick={() => setZoom((z) => zoomIn(z, 1.15))} aria-label={t('cases.boardZoomIn')}>+</button>
            </span>
          </div>}
          {check && (() => {
            // Список «проверьте»: по слабому концу, сначала то, чего нет; одна строка на лист
            const weak = new Map();
            allLinks.forEach(([a, b]) => [a, b].forEach((id) => { const [sure, why] = endOf(id); if (sure !== 'good' && !weak.has(id)) weak.set(id, { sure, why }); }));
            const rows = [...weak].sort(([, x], [, y]) => (x.sure === y.sure ? 0 : x.sure === 'bad' ? -1 : 1));
            return (
              <div className="chain-check">
                <p className="chain-note">{t('cases.checkNote')}</p>
                {rows.length ? rows.map(([id, { sure, why }]) => (
                  <p key={id} className="chain-why" data-sure={sure}><i />
                    <button type="button" className="chain-link" onClick={() => go(id)}>{nameOf(id)}</button> — {t(`cases.why_${why || 'check'}`)}
                    {why === 'missing' && onAttach && <> · <button type="button" className="chain-link" onClick={onAttach}>{t('cases.attachHere')}</button></>}
                  </p>
                )) : <p className="chain-why">{t('cases.checkAllGood')}</p>}
              </div>
            );
          })()}
          {draft && (
            <form className="chain-draft" onSubmit={addSheet}>
              {draft.from && <p className="chain-why">{t('cases.follows')} {byId[draft.from]?.title}</p>}
              <div className="chain-kinds" role="radiogroup" aria-label={t('cases.boardKind')}>
                {['event', 'person', 'company'].map((k) => <label key={k}><input type="radio" name="kind" value={k} checked={(draft.kind || 'event') === k} onChange={() => setDraft({ ...draft, kind: k })} /> {t(`cases.boardKind_${k}`)}</label>)}
              </div>
              <input name="title" required maxLength={120} autoFocus placeholder={t(draft.kind && draft.kind !== 'event' ? `cases.boardName_${draft.kind}` : 'cases.boardSheetTitle')} aria-label={t(draft.kind && draft.kind !== 'event' ? `cases.boardName_${draft.kind}` : 'cases.boardSheetTitle')} />
              {draft.kind && draft.kind !== 'event' && (
                <>
                  <input name="role" maxLength={80} placeholder={t('cases.boardRole')} aria-label={t('cases.boardRole')} />
                  <select name="side" defaultValue="theirs" aria-label={t('cases.boardSide')}>{SIDES.map((x) => <option key={x} value={x}>{t(`cases.side_${x}`)}</option>)}</select>
                </>
              )}
              <textarea name="text" rows={3} maxLength={1000} placeholder={t('cases.boardSheetText')} aria-label={t('cases.boardSheetText')} />
              <div><button type="submit" className="chain-put">{t('cases.boardPut')}</button> <button type="button" className="chain-link" onClick={() => setDraft(null)}>{t('common.cancel')}</button></div>
            </form>
          )}
          {party && !draft && partyMore(party)}
          {opened && !draft && (
            <div className="chain-board-more">
              <div className="chain-title">{opened.title}</div>
              {more(opened)}
              {proofOf(opened)}
              <div className="chain-draw">
                <button type="button" className="chain-link" aria-pressed={what === opened.id} onClick={() => setWhat(what === opened.id ? null : opened.id)}>{t(what === opened.id ? 'cases.whatIfOff' : 'cases.whatIf')}</button>
              </div>
              {fall && what === opened.id && (
                <div className="chain-what" aria-live="polite">
                  {fall.gone.size > 0 && <p><b>{t('cases.whatFalls', { title: opened.title })}</b> {[...fall.gone].map((id, i) => <React.Fragment key={id}>{i > 0 && ', '}<button type="button" className="chain-link" data-fall="gone" onClick={() => go(id)}>{byId[id].title}</button></React.Fragment>)}</p>}
                  {fall.held.length > 0 && <p><b>{t('cases.whatHeld')}</b> {fall.held.map((e, i) => (
                    <React.Fragment key={e.id}>{i > 0 && '; '}<button type="button" className="chain-link" onClick={() => go(e.id)}>{e.title}</button> — {t('cases.whatHeldBy')} {e.from.filter((f) => f.id !== what && !fall.gone.has(f.id)).map((f) => `«${byId[f.id]?.title}»`).join(', ')}</React.Fragment>
                  ))}</p>}
                  {!fall.gone.size && <p>{t(fall.held.length ? 'cases.whatNone' : 'cases.whatLeaf')}</p>}
                </div>
              )}
              {canDraw && (
                <div className="chain-draw">
                  <button type="button" className="chain-link" onClick={() => setPick(opened.id)}>{t('cases.boardTie')}</button>
                  <button type="button" className="chain-link" onClick={() => setDraft({ from: opened.id })}>{t('cases.boardAddFrom')}</button>
                  {opened.proof === 'drawn' && <button type="button" className="chain-link chain-quiet" onClick={() => dropSheet(opened.id)}>{t('cases.boardDropSheet')}</button>}
                </div>
              )}
            </div>
          )}
        </>
      ) : (
      <>
      {who.all.length > 0 && (
        <div className="chain-who-list">
          <div className="chain-col-h">{t('cases.whoTitle')}</div>
          {who.all.map((p) => <p key={p.id}><b>{p.name}</b>{(who.inside.get(p.id)?.label || p.role) && ` — ${who.inside.get(p.id)?.label || p.role}`}{who.inside.get(p.id) && `, ${nameOf(who.inside.get(p.id).to)}`}{!p.seen && <span className="chain-unsure"> · {t('cases.whoCheck')}</span>}</p>)}
        </div>
      )}
      <ol className="case-chain" ref={list} data-open={open ? '' : undefined}>
        <svg className="chain-arcs" aria-hidden="true">
          {arcs.map((a) => <path key={`${open}-${a.key}`} pathLength="1" className={a.up ? 'up' : 'down'} d={bend(a)} />)}
        </svg>
        {shown.map((e) => {
          const here = e.id === open;
          return (
            <li key={e.id} data-link={e.id} data-role={roleOf(e.id)} className={`chain-${e.proof}${e.duty ? ' is-duty' : ''}`} style={{ '--proof': PROOF_COLOR[e.proof] }}>
              <button type="button" className="chain-head" aria-expanded={here} onClick={() => setOpen(here ? null : e.id)}>{head(e)}</button>
              {here && more(e)}
              {proofOf(e)}
            </li>
          );
        })}
      </ol>
      </>
      )}
      </div>
      {onAsk && <CaseAsk onAsk={onAsk} go={go} nameOf={nameOf} who={who} chain={chain} />}
      </div>
    </div>
  );
};

export default CaseChain;
