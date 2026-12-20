import React, { useRef, useState } from 'react';

/**
 * Нить дела: одна линия сверху вниз, события лежат на ней без рамок и раскрываются нажатием.
 * knot — петля на нити с главным числом («узелок на память»): { value, unit, title, note, hint, tied, onToggle, busy, label }.
 * knot.action — { label, onClick }: главная кнопка справа от срока. aside — колонка справа от нити («Ближайшее»).
 * nodes — [{ id, when, title, note (видна всегда), count, text, actions: [{ label, onClick }], body }].
 * onPull — нить можно потянуть за конец (пальцем вниз или нажатием), чтобы вытянуть историю дальше.
 */
// «3 дня», «1 день», «5 дней»: слово по числу; ключи cabinet.knotDay_one|few|many|other
export const dayUnit = (n, t, language) => t(`cabinet.knotDay_${new Intl.PluralRules(language === 'en' ? 'en' : language === 'uz' ? 'uz' : 'ru').select(n)}`);

const CaseThread = ({ knot, nodes, aside, children, defaultOpen, onPull, pullLabel }) => {
  const [open, setOpen] = useState(defaultOpen ?? null);
  const [last, setLast] = useState(null); // закрытое событие остаётся в разметке, пока сворачивается
  const [pull, setPull] = useState(0);
  const drag = useRef(null); // { y, moved }
  const pullEnd = () => { if (pull > 40) onPull(); drag.current = drag.current && { moved: pull > 4 }; setPull(0); };
  return (
    <div className="thread">
      {knot && (
        <div className="thread-hero">
          <button type="button" className={`thread-knot${knot.tied ? ' tied' : ''}`} onClick={knot.onToggle} disabled={knot.busy || !knot.onToggle} aria-pressed={knot.onToggle ? Boolean(knot.tied) : undefined} aria-label={knot.label}>
            <span className="thread-knot-value">{knot.value}</span>
            {knot.unit && <span className="thread-knot-unit">{knot.unit}</span>}
          </button>
          <div className="thread-hero-text">
            <p className="thread-hero-title">{knot.title}</p>
            {knot.note && <p className="thread-hero-note">{knot.note}</p>}
            {knot.hint && <p className="thread-hero-hint" aria-live="polite">{knot.hint}</p>}
          </div>
          {knot.action && <button type="button" className="console-btn primary thread-hero-go" onClick={knot.action.onClick}>{knot.action.label}</button>}
        </div>
      )}
      <div className="thread-cols">
      <ol className="thread-nodes">
        {nodes.map((n, i) => {
          const isOpen = open === n.id;
          const foldable = Boolean(n.text || n.body || n.actions?.length);
          return (
            <li key={n.id} id={typeof n.id === 'string' ? n.id : undefined} className={isOpen ? 'open' : undefined} style={{ '--i': i }}>
              <button type="button" className="thread-node" onClick={() => { if (foldable) { setLast(open); setOpen(isOpen ? null : n.id); } }} aria-expanded={foldable ? isOpen : undefined}>
                <span className="thread-node-main">
                  {n.when && <span className="thread-when">{n.when}</span>}
                  <span className="thread-title">{n.title}</span>
                  {n.note && <span className="thread-note">{n.note}</span>}
                </span>
                {n.count != null && <span className="thread-count">{n.count}</span>}
              </button>
              {(isOpen || last === n.id) && (
                <div className={`thread-fold${isOpen ? ' open' : ''}`}>
                  <div className="thread-open">
                    {n.text && <p>{n.text}</p>}
                    {n.body}
                    {n.actions?.map((a) => <button key={a.label} type="button" className="thread-action" onClick={a.onClick}>{a.label}</button>)}
                  </div>
                </div>
              )}
            </li>
          );
        })}
        {onPull && (
          <li className="thread-pull-row" style={{ paddingTop: pull }}>
            <button type="button" className="thread-pull" style={{ touchAction: 'none' }}
              onPointerDown={(e) => { drag.current = { y: e.clientY }; e.currentTarget.setPointerCapture?.(e.pointerId); }}
              onPointerMove={(e) => drag.current?.y != null && setPull(Math.max(0, Math.min(64, e.clientY - drag.current.y)))}
              onPointerUp={pullEnd} onPointerCancel={() => { drag.current = null; setPull(0); }}
              onClick={() => { const moved = drag.current?.moved; drag.current = null; if (!moved) onPull(); }}>
              {pullLabel}
            </button>
          </li>
        )}
      </ol>
      {aside}
      </div>
      {children}
    </div>
  );
};

export default CaseThread;
