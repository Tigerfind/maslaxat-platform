import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ToastContainer, toast } from 'react-toastify';
import { useTranslation } from '../../i18n';
import { canLink, fallOf, inWords, kinOf, partiesOf, stepsOf, withBoard } from './chainLinks';
import { PROOF_COLOR } from './caseUi';
import ChainArt, { LAYERS, artOf, layersOf, partOf } from './chainArt';
import CaseAsk from './CaseAsk';
import BoardCanvas, { STEPS } from './BoardCanvas';
import ThreadCard, { Facts } from './ChainCard';
import { place, route } from './boardLayout';
import Splitter from '../UI/Splitter';
import './board.css';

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
const CARD = 356; // ширина карточки поверх полотна
const TOP = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype; // старый браузер разворачивает доску внутри страницы
const seenKey = (at) => `chain-seen:${at}`;

/**
 * words — слова дела на языке экрана, grown — что добавил последний документ ({ at, n, docs }),
 * aside — своя колонка справа вместо «Спросить по делу»: ({ go, nameOf, chain, who }) => узел, fill — доска занимает всю страницу, tools — свои действия страницы в той же строке.
 */
const CaseChain = ({ chain: baseIn, parties: partiesRaw, title = '', onAttach, loadPdf, defaultShape = 'thread', board: drawnIn, onBoardSave, onAsk, lead, words, grown, aside, fill, tools }) => {
  const { t } = useTranslation();
  const { chain: base, parties: partiesIn } = useMemo(() => inWords(baseIn, partiesRaw, words), [baseIn, partiesRaw, words]);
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
  const canvas = useRef(null);
  const [picked, setPicked] = useState(() => { try { return SHAPES.includes(localStorage.getItem(SHAPE_KEY)) ? localStorage.getItem(SHAPE_KEY) : defaultShape; } catch { return defaultShape; } });
  const [roomy, setRoomy] = useState(wide);
  useEffect(() => {
    const m = window.matchMedia?.('(min-width: 760px)');
    if (!m?.addEventListener) return undefined;
    const on = () => setRoomy(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  // На телефоне нить остаётся первым видом, полотно открывается на весь экран
  const [full, setFull] = useState(false);
  const root = useRef(null);
  // Верхний слой браузера: доска встаёт поверх меню и шапки, а беседа с elɘx справа не пересоздаётся
  useLayoutEffect(() => { if (full && TOP) root.current.showPopover(); }, [full]); // role=dialog ниже: «Назад» на Android (utils/native closeTop) сворачивает доску, а не уходит со страницы
  // Отказ от ИИ показывает тост приложения — он ниже верхнего слоя, поэтому доску сворачиваем (вопрос о согласии теперь при входе)
  useEffect(() => { const out = () => setFull(false); window.addEventListener('ai-consent:off', out); return () => window.removeEventListener('ai-consent:off', out); }, []);
  const shape = roomy ? picked : full ? 'board' : 'thread';
  const [line, setLine] = useState(null); // открытая нить: ключ «откуда>куда»
  const [pos, setPos] = useState(() => drawnIn?.pos || {});
  const [back, setBack] = useState(null); // раскладка до «Вернуть как было»
  const [offLayers, setOffLayers] = useState(() => new Set());
  useEffect(() => {
    if (!open && !pick && !draft && !what && !line && !full) return undefined;
    // Esc снимает сначала начатое черчение, потом выделение
    const esc = (x) => { if (x.key !== 'Escape') return; if (pick) setPick(null); else if (draft) setDraft(null); else if (what) setWhat(null); else if (line) setLine(null); else if (open) setOpen(null); else setFull(false); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [open, pick, draft, what, line, full]);
  // Доску изменили не здесь (новый разбор, юрист): берём свежую; свою раскладку, пока она сохраняется, не трогаем
  const posJob = useRef({ busy: false, next: null });
  useEffect(() => {
    setDrawn((d) => ((drawnIn?.rev || 0) > (d.rev || 0) ? { ...EMPTY, ...drawnIn } : d));
    if (!posJob.current.busy && drawnIn?.pos) setPos(drawnIn.pos);
  }, [drawnIn]);
  // Раскладка уходит отдельно от листов и по одной: быстрые перетаскивания сливаются в последнее
  const savePos = async (next) => {
    const job = posJob.current;
    setPos(next);
    job.next = next;
    if (job.busy) return;
    job.busy = true;
    while (job.next) {
      const sent = job.next;
      job.next = null;
      try { await onBoardSave({ pos: sent }); } catch (err) { if (!job.next) toast.error(err?.response?.data?.error || t('cases.boardSaveError')); }
    }
    job.busy = false;
  };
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
  const [off, setOff] = useState(() => new Set()); // виды нитей, выключенные в подписи цветов
  const [reveal, setReveal] = useState(() => new Set()); // раскрытое «+N»
  const [whole, setWhole] = useState(false); // «Показать всё дело»
  const [check, setCheck] = useState(false);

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
  const layers = useMemo(() => layersOf(chain), [chain]);
  const [seenAt, setSeenAt] = useState(null);
  const freshOn = Boolean(grown?.n) && seenAt !== grown.at && (() => { try { return !localStorage.getItem(seenKey(grown.at)); } catch { return true; } })();
  const isFresh = (x) => freshOn && x?.added === grown.at;
  const layerOf = (id) => (who.byId.has(id) ? 'parties' : layers.get(id));
  const inLayer = (id) => !offLayers.has(layerOf(id)) || id === open;
  const visible = (id) => inLayer(id) && matters(id);
  const matters = (id) => !essence || isFresh(byId[id]) || whole || what || view !== 'all' || essence.has(id) || reveal.has(id) || id === open;
  const near1 = (id) => [...(byId[id]?.from || []).map((f) => f.id), ...chain.filter((x) => x.from.some((f) => f.id === id)).map((x) => x.id)];
  const hidden = (id) => near1(id).filter((x) => inLayer(x) && !visible(x));
  const hiddenCount = essence && !whole && view === 'all' ? chain.filter((e) => inLayer(e.id) && !visible(e.id)).length : 0;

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
  const show = (id) => { setLine(null); setOpen(id); setReveal((r) => (r.has(id) ? r : new Set(r).add(id))); };
  const go = (id) => {
    show(id);
    if (shape === 'board') { requestAnimationFrame(() => canvas.current?.show(id)); return; }
    requestAnimationFrame(() => list.current?.querySelector(`[data-link="${id}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'center', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  };
  const fall = useMemo(() => what && byId[what] && fallOf(chain, what), [chain, byId, what]);
  const fallRole = (id) => (!fall ? undefined : id === what ? 'out' : fall.gone.has(id) ? 'gone' : fall.held.some((e) => e.id === id) ? 'held' : undefined);
  const lineEnds = line ? line.split('>') : [];
  const roleOf = (id) => (line ? (lineEnds.includes(id) ? 'here' : 'far') : id === open ? 'here' : kin?.up.has(id) ? 'up' : kin?.down.has(id) || near.has(id) ? 'down' : open ? 'far' : undefined);
  const more = (e) => {
    const next = chain.filter((x) => x.from.some((f) => f.id === e.id));
    return (
      <div className="chain-more">
        {shape === 'board' && <Facts rows={[
          ['what', t('cases.factWhat'), tagOf(e)], ['when', t('cases.txWhen'), e.date], ['amount', t('cases.factAmount'), e.amount],
          ['duty', t('cases.factDuty'), e.duty && [[e.duty.who, e.duty.to].filter(Boolean).join(' → '), e.duty.due && t('cases.dutyDue', { due: e.duty.due }), t(`cases.duty_${e.duty.state}`)].filter(Boolean).join(' · ')],
          ['proof', t('cases.factFrom'), proofOf(e)],
        ]} />}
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
      <span className="chain-title"><ChainArt item={e} size={20} />{e.title}</span>
      {e.duty && <span className="chain-duty">{[e.duty.who, e.duty.to].filter(Boolean).join(' → ')} <b data-state={e.duty.state}>{t(`cases.duty_${e.duty.state}`)}</b></span>}
    </>
  );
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
  const isParty = (x) => who.byId.has(x.id);
  // Мелкие строки под именем: число их задаёт высоту листа на полотне
  const subsOf = (x) => (isParty(x) ? [!x.seen && <span key="s" className="chain-sub chain-unsure">{t('cases.whoCheck')}</span>] : [
    (x.duty || x.date) && <span key="d" className="chain-sub">{x.duty ? t('cases.dutyDue', { due: x.duty.due || '—' }) : x.date}</span>,
    x.duty && <span key="o" className="chain-sub"><b data-state={x.duty.state}>{t(`cases.duty_${x.duty.state}`)}</b></span>,
    !['document', 'missing'].includes(x.proof) && <span key="p" className="chain-sub chain-proof-word">{proofText(x)}</span>,
  ]).filter(Boolean);
  const node = (x) => {
    const tag = tagOf(x);
    const more = hidden(x.id);
    return (
      <div className={`chain-node chain-tone-${toneOf(x)}`}>
        <button type="button" data-link={x.id} data-col={isParty(x) ? 'who' : steps.get(x.id) || 0} data-role={roleOf(x.id)} data-fall={fallRole(x.id)} data-fresh={isFresh(x) ? '' : undefined} className={`chain-sheet${x.by || x.proof === 'drawn' ? ' chain-drawn' : ''}`} aria-expanded={x.id === open} title={isParty(x) ? undefined : proofText(x)}
          onClick={() => { setWhat(null); if (pick) tie(x.id); else if (x.id === open) setOpen(null); else go(x.id); }}>
          <span className="chain-pic"><ChainArt item={x} />{isFresh(x) && <i className="chain-fresh">{t('cases.boardFresh')}</i>}</span>
          <span className="chain-tag">{tag}</span>
          <span className="chain-name">{nameOf2(x, tag)}</span>
          {subsOf(x)}
        </button>
        {more.length > 0 && <button type="button" className="chain-plus" aria-label={t('cases.boardMore', { n: more.length })} title={t('cases.boardMore', { n: more.length })} onClick={() => setReveal((r) => new Set([...r, ...more]))}>+{more.length}</button>}
      </div>
    );
  };
  const item = (id) => byId[id] || who.byId.get(id);

  // Полотно: что видно, где стоит и как идут нити. whole — вся схема для PDF, без выделения и выключенных слоёв
  const layOut = (at, all = false) => {
    const see = (x) => all || (isParty(x) ? inLayer(x.id) : visible(x.id));
    const crowd = who.all.filter(see);
    const orgs = SIDES.flatMap((side) => crowd.filter((p) => p.kind !== 'person' && (p.side || 'neutral') === side));
    const people = crowd.filter((p) => p.kind === 'person');
    const home = (p) => orgs.find((o) => o.id === who.inside.get(p.id)?.to)?.id;
    const alone = people.filter((p) => !home(p));
    // Строка на компанию: слева её люди, справа она сама — нити короткие и не путаются
    const rows = [...orgs.map((o) => ({ men: people.filter((p) => home(p) === o.id).map((p) => p.id), org: o.id })), ...(alone.length ? [{ men: alone.map((p) => p.id), org: null }] : [])];
    const sheets = chain.filter(see);
    const byStep = [];
    sheets.forEach((e) => { const n = Math.max(0, steps.get(e.id) || 0); (byStep[n] = byStep[n] || []).push(e); });
    const cols = byStep.filter(Boolean);
    const nodes = new Map([...crowd, ...sheets].map((x) => [x.id, { name: nameOf2(x, tagOf(x)), subs: subsOf(x).length }]));
    const { boxes, heads: xs, top } = place({ nodes, rows, cols, pos: at });
    let part = 0;
    const heads = rows.length ? [{ key: 'who', x: 0, text: t('cases.layer_parties') }] : [];
    // названия разделов стоят над столбцами, только пока столбцы на местах
    if (!Object.keys(at).length) cols.forEach((col, i) => { const n = Math.max(...col.map((e) => LAYERS.indexOf(layers.get(e.id)))); if (n > part) { part = n; heads.push({ key: i, x: xs[i], text: t(`cases.layer_${LAYERS[n]}`) }); } });
    const ends = (id) => boxes.has(id);
    const lit = new Set((kin?.links || []).map(([a, b]) => `${a}>${b}`));
    const raw = [
      ...chain.flatMap((e) => e.from.map((f) => ({ from: f.id, to: e.id, label: f.why, drawn: f.drawn, ok: f.ok, loose: e.proof === 'words', lit: lit.has(`${f.id}>${e.id}`) }))),
      // Человек → бумага (подписала, выдал) — нить второго ряда: видна, только когда открыт человек или бумага
      ...who.all.flatMap((p) => p.ties.filter((x) => all || who.byId.has(x.to) || p.kind !== 'person' || open === p.id || open === x.to).map((x) => ({ from: p.id, to: x.to, label: x.label, drawn: x.drawn, dropFrom: x.from, lit: open === p.id || open === x.to || who.inside.get(p.id)?.to === open }))),
    ].filter((l) => ends(l.from) && ends(l.to)).map((l) => {
      const key = `${l.from}>${l.to}`; const kind = kindOf(l.from, l.to);
      const mine = !all && open && (l.from === open || l.to === open || who.inside.get(l.from)?.to === open);
      return { ...l, key, kind, mine, on: !all && line === key, sure: sureOf(l.from, l.to), mute: !all && Boolean((line && line !== key) || (open && !(l.lit && mine)) || (!check && off.has(kind))) };
    }).filter((l) => all || check || !off.has(l.kind));
    const threads = route([...raw].sort((a, b) => Number(b.on) - Number(a.on) || Number(Boolean(b.mine)) - Number(Boolean(a.mine))), boxes).map((l) => ({
      ...l, shownSure: check ? l.sure : undefined, say: `${nameOf(l.from)} → ${nameOf(l.to)}${l.label ? `: ${l.label}` : ''}`,
      cls: [(l.on || (!line && l.lit)) && 'lit', l.loose && 'loose', l.drawn && 'drawn', fall && [l.from, l.to].every((id) => id === what || fall.gone.has(id)) && 'gone'].filter(Boolean).join(' '),
    }));
    return { boxes, heads, top, threads };
  };
  const [drag, setDrag] = useState(null);
  const at = drag || pos;
  const map = shape === 'board' && chain.length + who.all.length > 0 ? layOut(at) : null;
  // Первое же движение закрепляет всю картину: дальше ничего не съезжает само, новое встаёт на свободное место
  const snap = () => ({ ...pos, ...Object.fromEntries([...map.boxes].map(([id, b]) => [id, { x: Math.round(b.x), y: Math.round(b.y) }])) });
  const drop = (id, to) => { setBack(null); savePos({ ...snap(), [id]: to }); setDrag(null); };
  const movedAny = Object.keys(pos).length > 0;
  const toggleLayer = (k) => setOffLayers((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const layerCount = (k) => (k === 'parties' ? who.all.length : chain.filter((e) => layers.get(e.id) === k).length);
  const layerList = LAYERS.filter(layerCount);
  const thread = line && map?.threads.find((l) => l.key === line);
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
      {/* откуда участник взят: документы листов, с которыми он связан */}
      <Facts rows={[['proof', t('cases.factFrom'), [...new Set(p.ties.map((x) => byId[x.to] && placeOf(byId[x.to])).filter(Boolean))].join('; ')]]} />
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
      const { boxes, threads } = layOut(pos, true);
      const nodes = [...boxes].map(([id, b]) => { const x = item(id); const tag = tagOf(x); return { id, x: b.x, y: b.y, art: artOf(x), tone: toneOf(x), tag, name: nameOf2(x, tag), sub: isParty(x) ? '' : x.duty ? `${t('cases.dutyDue', { due: x.duty.due || '—' })}\n${t(`cases.duty_${x.duty.state}`)}` : x.date || '' }; });
      const scene = {
        nodes, links: threads.map((l) => ({ kind: l.kind, d: l.d, label: l.text, x: l.x, y: l.y, tip: STEPS.includes(l.kind) ? l.tip : undefined })),
        legend: KINDS.filter((k) => threads.some((l) => l.kind === k)).map((key) => ({ key, text: t(`cases.thread_${key}`) })),
        sides: ['ours', 'theirs', 'neutral', 'money', 'object', 'miss'].filter((k) => nodes.some((n) => n.tone === k || (k === 'ours' && ['doc', 'drawn'].includes(n.tone)))).map((key) => ({ key, text: t(`cases.tone_${key}`) })),
      };
      const url = URL.createObjectURL(await loadPdf(scene));
      Object.assign(document.createElement('a'), { href: url, download: `${[t('cases.chain'), title].filter(Boolean).join(' — ')}.pdf` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { toast.error(t('cases.chainPdfError')); } finally { setSaving(false); }
  };
  const bend = ({ from, to }) => `M${KNOT_X} ${from} C${KNOT_X - Math.min(26, 10 + Math.abs(to - from) / 14)} ${from}, ${KNOT_X - Math.min(26, 10 + Math.abs(to - from) / 14)} ${to}, ${KNOT_X} ${to}`;

  const threadActions = (l) => {
    if (!canDraw) return null;
    if (l.drawn) return <div className="chain-draw"><button type="button" className="chain-link chain-quiet" onClick={() => { setLine(null); dropLink(l.dropFrom || l.from, l.dropFrom && l.dropFrom !== l.from ? l.from : l.to); }}>{t('cases.boardDropLink')}</button></div>;
    if (who.byId.has(l.from)) return null; // связь участника elex не отмечается: её правят, начертив свою
    return (
      <div className="chain-draw">
        {l.ok ? <><span className="chain-ok">{t(`cases.markedBy_${l.ok}`)}</span><button type="button" className="chain-link chain-quiet" onClick={() => mark(l.from, l.to, null)}>{t('cases.markUndo')}</button></>
          : <><button type="button" className="chain-link" onClick={() => mark(l.from, l.to, true)}>{t('cases.markOk')}</button><button type="button" className="chain-link chain-quiet" onClick={() => { setLine(null); mark(l.from, l.to, false); }}>{t('cases.markNo')}</button></>}
      </div>
    );
  };
  const draftForm = draft && (
            <form className="chain-draft" onSubmit={addSheet}>
              {draft.from && <p className="chain-why">{t('cases.follows')} {nameOf(draft.from)}</p>}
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
          );
  const panel = Boolean(draft || thread || opened || party || check);
  const closePanel = () => { if (draft) setDraft(null); else if (thread) setLine(null); else if (open) setOpen(null); else setCheck(false); setWhat(null); };
  const canvasOn = shape === 'board';
  return (
    <div ref={root} popover={full && TOP ? 'manual' : undefined} role={full ? 'dialog' : undefined} aria-label={full ? t('cases.chain') : undefined} className={`chain-root${full ? ' chain-full' : ''}${fill || full ? ' chain-fill' : ''}`}>
      {full && TOP && <ToastContainer position="top-center" autoClose={5000} />}{/* общие сообщения остались под верхним слоем */}
      <div className="chain-bar">
        <div>
          {!full && tools}
          {roomy && !full && <span className="chain-shapes" role="group">{SHAPES.map((v) => <button key={v} type="button" className="chain-view" aria-pressed={shape === v} onClick={() => { setView('all'); pickShape(v); }}>{t(`cases.chain_${v}`)}</button>)}</span>}
          {canDraw && canvasOn && <button type="button" className="chain-link" onClick={() => { setPick(null); setLine(null); setDraft({ from: null }); }}>{t('cases.boardAddSheet')}</button>}
          {loadPdf && <button type="button" className="chain-link" disabled={saving} onClick={save}>{t(saving ? 'cases.chainPdfWait' : 'cases.chainPdf')}</button>}
          {canvasOn && movedAny && <button type="button" className="chain-link" onClick={() => { setBack(pos); savePos({}); }}>{t('cases.boardReset')}</button>}
          {(chain.length > 0 || full) && <button type="button" className="chain-link" aria-pressed={full} onClick={() => setFull(!full)}>{t(full ? 'cases.boardFullOff' : roomy ? 'cases.boardFull' : 'cases.boardCanvas')}</button>}
        </div>
        <div role="group" aria-label={t('cases.chain')}>
          {!canvasOn && VIEWS.filter((v) => v === 'all' || counts[v]).map((v) => (
            <button key={v} type="button" className="chain-view" aria-pressed={view === v} onClick={() => { setView(v); setOpen(null); }}>{t(`cases.chain_${v}`)} <span>{counts[v]}</span></button>
          ))}
          {layerList.length > 1 && <span className="chain-layers" role="group" aria-label={t('cases.layers')}>
            <span aria-hidden="true">{t('cases.layersShow')}</span>
            {layerList.map((k) => <button key={k} type="button" aria-pressed={!offLayers.has(k)} onClick={() => toggleLayer(k)}>{t(`cases.layer_${k}`)} <span>{layerCount(k)}</span></button>)}
            {offLayers.size > 0 && <button type="button" className="chain-link" onClick={() => setOffLayers(new Set())}>{t('cases.layersAll')}</button>}
          </span>}
        </div>
      </div>
      <p className="chain-note" aria-live="polite">
        {pick ? <>{t('cases.boardPickHint', { title: nameOf(pick) })} <button type="button" className="chain-link" onClick={() => setPick(null)}>{t('common.cancel')}</button></>
          : undo ? <>{t('cases.boardRemoved')} <button type="button" className="chain-link" onClick={() => commit(undo)}>{t('cases.boardUndo')}</button></>
            : back ? <>{t('cases.boardResetDone')} <button type="button" className="chain-link" onClick={() => { savePos(back); setBack(null); }}>{t('cases.boardUndo')}</button></>
              : freshOn ? <b className="chain-grown">{t(grown.docs?.length ? 'cases.boardGrown' : 'cases.boardGrownPlain', { n: grown.n, docs: (grown.docs || []).join(', ') })} <button type="button" className="chain-link" onClick={() => { try { localStorage.setItem(seenKey(grown.at), '1'); } catch { /* приватный режим */ } setSeenAt(grown.at); }}>{t('cases.boardGrownOk')}</button></b>
                : chain.length ? t(canvasOn ? (canDraw ? 'cases.chainCanvasHint' : 'cases.chainCanvasHintRead') : 'cases.chainHint') : null}
      </p>

      <div className={aside || onAsk ? 'chain-desk' : undefined}>
      <div className="chain-desk-main">
      {lead}
      {canvasOn ? (
        <>
          {/* пустая доска (своя доска юриста по делу без разбора elex): первый лист кладут прямо сюда */}
          {!map && canDraw && !draft && <button type="button" className="chain-empty" onClick={() => setDraft({ from: null })}><span>{t('cases.boardAddSheet')}</span>{t('cases.boardEmptyHint')}</button>}
          {!map && draft && <div className="chain-panel-alone">{draftForm}</div>}
          {map && <BoardCanvas ref={canvas} {...map} fill={fill || full} inset={panel && roomy ? CARD : 0} node={(id) => node(item(id))}
            attrs={{ 'data-check': check ? '' : undefined, 'data-what': fall ? '' : undefined, 'data-open': (open || line) && !pick && !fall ? '' : undefined, 'data-pick': pick ? '' : undefined }}
            onMove={canDraw ? (id, to) => setDrag((d) => ({ ...(d || snap()), [id]: to })) : undefined} onDrop={drop}
            onThread={(l) => { if (pick) return; setOpen(null); setWhat(null); setDraft(null); setLine(l.key === line ? null : l.key); requestAnimationFrame(() => canvas.current?.show(l.from, l.to)); }}
            onEmpty={() => { setOpen(null); setLine(null); setWhat(null); }}>
            {!map.boxes.size && <p className="chain-none">{t('cases.layersNone')}</p>}
            {panel && <div className="chain-panel" data-still>
              <button type="button" className="chain-close" aria-label={t('common.close')} onClick={closePanel}>×</button>
              {draftForm}
              {!draft && thread && <div className="chain-board-more"><ThreadCard link={{ ...thread, why: thread.label }} item={item} go={go} proofOf={proofOf} whoOf={whoOf} next={(id) => chain.filter((x) => x.from.some((f) => f.id === id))} actions={threadActions(thread)} /></div>}
          {party && !draft && !thread && partyMore(party)}
          {opened && !draft && !thread && (
            <div className="chain-board-more">
              <div className="chain-title">{opened.title}</div>
              {more(opened)}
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
          {check && !draft && !thread && !open && (() => {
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
            </div>}
          </BoardCanvas>}
          {map && <div className="chain-legend">
            <button type="button" className="chain-link" aria-pressed={check} onClick={() => { setCheck(!check); setOpen(null); setLine(null); if (!check) setWhole(true); }}>{t(check ? 'cases.boardCheckDone' : 'cases.boardCheck')}</button>
            {check ? ['good', 'warn', 'bad'].map((k) => <span key={k} className="chain-sure" data-sure={k}><i />{t(`cases.sure_${k}`)} <b>{allLinks.filter(([a, b]) => sureOf(a, b) === k).length}</b></span>) : KINDS.filter((k) => off.has(k) || map.threads.some((l) => l.kind === k)).map((k) => (
              <button key={k} type="button" className="chain-link chain-quiet" data-kind={k} aria-pressed={!off.has(k)} onClick={() => setOff((o) => { const n = new Set(o); if (n.has(k)) n.delete(k); else n.add(k); return n; })}><i />{t(`cases.thread_${k}`)}</button>
            ))}
            {!check && hiddenCount > 0 && <button type="button" className="chain-link" onClick={() => setWhole(true)}>{t('cases.boardShowAll', { n: hiddenCount })}</button>}
          </div>}
        </>
      ) : (
      <>
      {who.all.length > 0 && !offLayers.has('parties') && (
        <div className="chain-who-list">
          <div className="chain-col-h">{t('cases.whoTitle')}</div>
          {who.all.map((p) => <p key={p.id}><b>{p.name}</b>{(who.inside.get(p.id)?.label || p.role) && ` — ${who.inside.get(p.id)?.label || p.role}`}{who.inside.get(p.id) && `, ${nameOf(who.inside.get(p.id).to)}`}{!p.seen && <span className="chain-unsure"> · {t('cases.whoCheck')}</span>}</p>)}
        </div>
      )}
      <ol className="case-chain" ref={list} data-open={open ? '' : undefined}>
        <svg className="chain-arcs" aria-hidden="true">
          {arcs.map((a) => <path key={`${open}-${a.key}`} pathLength="1" className={a.up ? 'up' : 'down'} d={bend(a)} />)}
        </svg>
        {shown.filter((e) => inLayer(e.id)).map((e) => {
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
      {(aside || onAsk) && (
        <div className="chain-aside">
          <Splitter name="board-ask" edge="left" min={280} max={680} keep={360} label={t('cases.boardSplit')} />
          {aside ? aside({ go, nameOf, chain, who, pointed: item(open) }) : <CaseAsk onAsk={onAsk} go={go} nameOf={nameOf} who={who} chain={chain} />}
        </div>
      )}
      </div>
    </div>
  );
};

export default CaseChain;
