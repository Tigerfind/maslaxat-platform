import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'react-toastify';
import { useTranslation } from '../../i18n';
import { kinOf } from './chainLinks';
import { PROOF_COLOR } from './caseUi';

const KNOT_X = 30;
const KNOT_Y = 12;
const VIEWS = ['all', 'duty', 'missing'];

/**
 * Цепочка дела: что случилось, откуда это известно, что из чего вытекает и кто кому из-за этого должен.
 * Нить сплошная там, где есть документ, пунктирная — где только слова, и рвётся там, где бумаги нет.
 * Нажатие на звено проводит дуги к его причинам и следствиям, остальное уходит в тень.
 */
const CaseChain = ({ chain, title = '', onAttach, loadPdf }) => {
  const { t } = useTranslation();
  const [view, setView] = useState('all');
  const [open, setOpen] = useState(null);
  const [arcs, setArcs] = useState([]);
  const [saving, setSaving] = useState(false);
  const list = useRef(null);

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
    if (!open || !window.ResizeObserver) return undefined;
    const watch = new ResizeObserver(draw);
    watch.observe(list.current);
    return () => watch.disconnect();
  }, [kin, open, view]);

  const go = (id) => {
    setOpen(id);
    requestAnimationFrame(() => list.current?.querySelector(`[data-link="${id}"]`)?.scrollIntoView({ block: 'center', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }));
  };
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
        </div>
        {loadPdf && <button type="button" className="chain-link" disabled={saving} onClick={save}>{t(saving ? 'cases.chainPdfWait' : 'cases.chainPdf')}</button>}
      </div>
      <p className="chain-note">{t('cases.chainHint')}</p>

      <ol className="case-chain" ref={list} data-open={open ? '' : undefined}>
        <svg className="chain-arcs" aria-hidden="true">
          {arcs.map((a) => <path key={`${open}-${a.key}`} pathLength="1" className={a.up ? 'up' : 'down'} d={bend(a)} />)}
        </svg>
        {shown.map((e) => {
          const here = e.id === open;
          const role = here ? 'here' : kin?.up.has(e.id) ? 'up' : kin?.down.has(e.id) ? 'down' : open ? 'far' : undefined;
          const place = e.source && [e.source.name, e.source.page && t('cases.page', { n: e.source.page })].filter(Boolean).join(', ');
          const next = here ? chain.filter((x) => x.from.some((f) => f.id === e.id)) : [];
          return (
            <li key={e.id} data-link={e.id} data-role={role} className={`chain-${e.proof}${e.duty ? ' is-duty' : ''}`} style={{ '--proof': PROOF_COLOR[e.proof] }}>
              <button type="button" className="chain-head" aria-expanded={here} onClick={() => setOpen(here ? null : e.id)}>
                {(e.date || e.duty?.due) && <span className="chain-date">{e.duty?.due ? t('cases.dutyDue', { due: e.duty.due }) : e.date}</span>}
                <span className="chain-title">{e.title}</span>
                {e.duty && <span className="chain-duty">{[e.duty.who, e.duty.to].filter(Boolean).join(' → ')} <b data-state={e.duty.state}>{t(`cases.duty_${e.duty.state}`)}</b></span>}
              </button>
              {here && (
                <div className="chain-more">
                  {e.text && <p>{e.text}</p>}
                  {e.from.map((f) => <p key={f.id} className="chain-why">{t('cases.follows')} <button type="button" className="chain-link" onClick={() => go(f.id)}>{byId[f.id].title}</button>{f.why && `: ${f.why}`}</p>)}
                  {next.map((x) => <p key={x.id} className="chain-why">{t('cases.leadsTo')} <button type="button" className="chain-link" onClick={() => go(x.id)}>{x.title}</button></p>)}
                  {e.quote && <blockquote>«{e.quote}»</blockquote>}
                </div>
              )}
              <div className="chain-proof"><span>{t(`cases.proof_${e.proof}`)}</span>{place && `: ${place}`}
                {e.proof === 'missing' && onAttach && <button type="button" className="chain-link" onClick={onAttach}>{t('cases.attachHere')}</button>}
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
};

export default CaseChain;
