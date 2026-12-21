import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from '../../i18n';
import { canLink, kinOf, stepsOf, withBoard } from './chainLinks';
import { PROOF_COLOR } from './caseUi';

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
const EMPTY = { rev: 0, sheets: [], links: [] };
const newId = () => `u${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const CaseChain = ({ chain: base, title = '', onAttach, loadPdf, defaultShape = 'thread', board: drawnIn, onBoardSave }) => {
  const { t } = useTranslation();
  // Начерченное людьми: свои листы и нити поверх цепочки ИИ (сохраняет onBoardSave)
  const [drawn, setDrawn] = useState(() => ({ ...EMPTY, ...drawnIn }));
  const [pick, setPick] = useState(null); // лист, от которого тянем нить: ждём, куда нажмут
  const [draft, setDraft] = useState(null); // { from } — форма своего листа открыта
  const [undo, setUndo] = useState(null);
  const chain = useMemo(() => withBoard(base, drawn), [base, drawn]);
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
    if (!open && !pick && !draft) return undefined;
    // Esc снимает сначала начатое черчение, потом выделение
    const esc = (x) => { if (x.key !== 'Escape') return; if (pick) setPick(null); else if (draft) setDraft(null); else setOpen(null); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open, pick, draft]);
  const commit = async (next, { undoable = false } = {}) => {
    const before = drawn;
    setDrawn({ ...next, rev: before.rev });
    setUndo(undoable ? before : null);
    try {
      setDrawn(await onBoardSave({ rev: before.rev, sheets: next.sheets, links: next.links }));
    } catch (err) {
      setDrawn(before);
      setUndo(null);
      toast.error(err?.response?.data?.error || t('cases.boardSaveError'));
    }
  };
  const addSheet = (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const sheet = { id: newId(), title: String(f.get('title')).trim(), text: String(f.get('text') || '').trim() };
    if (!sheet.title) return;
    commit({ sheets: [...drawn.sheets, sheet], links: draft.from ? [...drawn.links, { from: draft.from, to: sheet.id }] : drawn.links });
    setDraft(null);
    setOpen(sheet.id);
  };
  const tie = (to) => {
    if (!canLink(chain, pick, to)) { toast.info(t('cases.boardNoLoop')); return; }
    commit({ sheets: drawn.sheets, links: [...drawn.links, { from: pick, to }] });
    setPick(null);
    setOpen(to);
  };
  const dropSheet = (id) => { commit({ sheets: drawn.sheets.filter((x) => x.id !== id), links: drawn.links.filter((l) => l.from !== id && l.to !== id) }, { undoable: true }); setOpen(null); };
  const dropLink = (from, to) => commit({ sheets: drawn.sheets, links: drawn.links.filter((l) => !(l.from === from && l.to === to)) }, { undoable: true });
  const proofText = (e) => t(e.proof === 'drawn' ? `cases.drawnBy_${e.by || 'lawyer'}` : `cases.proof_${e.proof}`);
  const pickShape = (v) => { setPicked(v); setOpen(null); try { localStorage.setItem(SHAPE_KEY, v); } catch { /* приватный режим */ } };
  const steps = useMemo(() => stepsOf(chain), [chain]);
  const [threads, setThreads] = useState([]);

  const byId = useMemo(() => Object.fromEntries(chain.map((e) => [e.id, e])), [chain]);
  const kin = useMemo(() => open && kinOf(chain, open), [chain, open]);
  const counts = { all: chain.length, duty: chain.filter((e) => e.duty).length, missing: chain.filter((e) => e.proof === 'missing').length };
  // Открытое звено тянет за собой родню, даже если выбран только один вид звеньев
  const shown = chain.filter((e) => view === 'all' || (view === 'duty' ? e.duty : e.proof === 'missing') || e.id === open || kin?.up.has(e.id) || kin?.down.has(e.id));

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

  useLayoutEffect(() => {
    if (shape !== 'board') return undefined;
    const draw = () => {
      const root = board.current;
      if (!root) return;
      const o = root.getBoundingClientRect();
      const box = (id) => { const el = root.querySelector(`[data-link="${id}"]`); if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left - o.left, r: r.right - o.left, y: r.top - o.top + Math.min(26, r.height / 2) }; };
      const lit = new Set((kin?.links || []).map(([a, b]) => `${a}-${b}`));
      setThreads(chain.flatMap((e) => e.from.map((f) => {
        const a = box(f.id); const b = box(e.id);
        if (!a || !b || b.l <= a.r) return null;
        const m = (a.r + b.l) / 2;
        const loose = [e.proof, byId[f.id]?.proof].some((p) => p === 'words' || p === 'missing');
        return { key: `${f.id}-${e.id}`, d: `M${a.r} ${a.y} C${m} ${a.y}, ${m} ${b.y}, ${b.l} ${b.y}`, lit: lit.has(`${f.id}-${e.id}`), loose, drawn: f.drawn };
      })).filter(Boolean));
    };
    draw();
    if (!window.ResizeObserver) return undefined;
    const watch = new ResizeObserver(draw);
    watch.observe(board.current);
    return () => watch.disconnect();
  }, [shape, kin, view, chain, byId]);

  const go = (id) => {
    setOpen(id);
    const where = shape === 'board' ? board : list;
    requestAnimationFrame(() => where.current?.querySelector(`[data-link="${id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  };
  const roleOf = (id) => (id === open ? 'here' : kin?.up.has(id) ? 'up' : kin?.down.has(id) ? 'down' : open ? 'far' : undefined);
  const more = (e) => {
    const next = chain.filter((x) => x.from.some((f) => f.id === e.id));
    return (
      <div className="chain-more">
        {e.text && <p>{e.text}</p>}
        {e.from.map((f) => <p key={f.id} className="chain-why">{t('cases.follows')} <button type="button" className="chain-link" onClick={() => go(f.id)}>{byId[f.id].title}</button>{f.why && `: ${f.why}`}{f.drawn && canDraw && <> · <button type="button" className="chain-link chain-quiet" onClick={() => dropLink(f.id, e.id)}>{t('cases.boardDropLink')}</button></>}</p>)}
        {next.map((x) => <p key={x.id} className="chain-why">{t('cases.leadsTo')} <button type="button" className="chain-link" onClick={() => go(x.id)}>{x.title}</button></p>)}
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
      <span className="chain-title">{e.title}</span>
      {e.duty && <span className="chain-duty">{[e.duty.who, e.duty.to].filter(Boolean).join(' → ')} <b data-state={e.duty.state}>{t(`cases.duty_${e.duty.state}`)}</b></span>}
    </>
  );
  const cols = [];
  shown.forEach((e) => { const n = Math.max(0, steps.get(e.id) || 0); (cols[n] = cols[n] || []).push(e); });
  const opened = open && byId[open];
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
            : t(shape === 'board' ? 'cases.chainBoardHint' : 'cases.chainHint')}
      </p>

      {shape === 'board' ? (
        <>
          <div className="chain-board-wrap">
            <div className="chain-board" ref={board} data-open={open && !pick ? '' : undefined} data-pick={pick ? '' : undefined}>
              <svg className="chain-threads" aria-hidden="true">
                {threads.map((l) => <path key={`${open}-${l.key}`} pathLength="1" d={l.d} className={[l.lit && 'lit', l.loose && 'loose', l.drawn && 'drawn'].filter(Boolean).join(' ') || undefined} />)}
              </svg>
              {cols.map((col, i) => col && (
                <div key={i} className="chain-col">
                  <div className="chain-col-h">{t('cases.chainStep', { n: i + 1 })}{(() => { const ds = col.map((e) => e.date).filter(Boolean); return ds.length ? <span>{ds[0] === ds[ds.length - 1] ? ds[0] : `${ds[0]} — ${ds[ds.length - 1]}`}</span> : null; })()}</div>
                  {col.map((e) => (
                    <button key={e.id} type="button" data-link={e.id} data-role={roleOf(e.id)} className={`chain-sheet chain-${e.proof}`} style={{ '--proof': PROOF_COLOR[e.proof] }} aria-expanded={e.id === open} onClick={() => (pick ? tie(e.id) : setOpen(e.id === open ? null : e.id))}>
                      {head(e)}
                      <span className="chain-proof"><span>{proofText(e)}</span></span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>
          {draft && (
            <form className="chain-draft" onSubmit={addSheet}>
              {draft.from && <p className="chain-why">{t('cases.follows')} {byId[draft.from]?.title}</p>}
              <input name="title" required maxLength={120} autoFocus placeholder={t('cases.boardSheetTitle')} aria-label={t('cases.boardSheetTitle')} />
              <textarea name="text" rows={3} maxLength={1000} placeholder={t('cases.boardSheetText')} aria-label={t('cases.boardSheetText')} />
              <div><button type="submit" className="chain-put">{t('cases.boardPut')}</button> <button type="button" className="chain-link" onClick={() => setDraft(null)}>{t('common.cancel')}</button></div>
            </form>
          )}
          {opened && !draft && (
            <div className="chain-board-more">
              <div className="chain-title">{opened.title}</div>
              {more(opened)}
              {proofOf(opened)}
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
      )}
    </div>
  );
};

export default CaseChain;
