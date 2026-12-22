import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import { boundsOf, W } from './boardLayout';

const STEP = 6; // сдвиг меньше — это нажатие, а не перетаскивание
const MIN = 0.15; const MAX = 1.6;
const PAD = 28;
export const STEPS = ['money', 'demand', 'object', 'base']; // нити «из одного — другое»: у них есть направление
const clamp = (k) => Math.min(MAX, Math.max(MIN, k));
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Полотно доски: листы можно двигать, само полотно — тянуть и приближать (колесо, щипок, кнопки).
 * boxes — где стоят листы (boardLayout.place), threads — нити (boardLayout.route). Что нарисовать на листе, решает node(id).
 * fill — полотно занимает экран: колесо двигает его; иначе колесо листает страницу, а масштаб — с Ctrl.
 */
const BoardCanvas = React.forwardRef(({ boxes, heads = [], top, threads, node, fill, attrs, onMove, onDrop, onThread, onEmpty, inset = 0, children }, ref) => {
  const { t } = useTranslation();
  const wrap = useRef(null);
  const [cam, setCam] = useState({ x: PAD, y: PAD - top, k: 1 });
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [glide, setGlide] = useState(false);
  const [hold, setHold] = useState(null); // 'pan' | id листа, который тянут
  const now = useRef({}); now.current = { cam, boxes, size, inset };
  const dragged = useRef(false);
  const bounds = useMemo(() => boundsOf(boxes, top), [boxes, top]);

  const fit = useCallback((least = MIN) => {
    const { size: s } = now.current;
    if (!bounds || !s.w) return;
    const k = Math.max(least, clamp(Math.min((s.w - PAD * 2) / bounds.w, (s.h - PAD * 2) / bounds.h, 1)));
    const wide = bounds.w * k <= s.w - PAD; const tall = bounds.h * k <= s.h - PAD;
    setCam({ k, x: wide ? (s.w - bounds.w * k) / 2 - bounds.x * k : PAD - bounds.x * k, y: tall ? (s.h - bounds.h * k) / 2 - bounds.y * k : PAD - bounds.y * k });
  }, [bounds]);
  const zoom = (f, at) => setCam((c) => {
    const { size: s } = now.current;
    const k = clamp(c.k * f); const p = at || { x: s.w / 2, y: s.h / 2 };
    return { k, x: p.x - ((p.x - c.x) * k) / c.k, y: p.y - ((p.y - c.y) * k) / c.k };
  });
  const smooth = (run) => { setGlide(!calm()); run(); setTimeout(() => setGlide(false), 380); };

  const showRef = useRef(null);
  useImperativeHandle(ref, () => (showRef.current = {
    // Показать листы, если они за краем или под карточкой; не помещаются вместе — отодвинуть доску
    show: (...ids) => {
      const { boxes: all, cam: c, size: s, inset: side } = now.current;
      const b = boundsOf(new Map(ids.filter((id) => all.has(id)).map((id) => [id, all.get(id)])), Infinity);
      if (!b || !s.w) return;
      const w = s.w - side; const k = Math.min(c.k, Math.max(0.45, (w - 32) / b.w));
      const l = b.x * k + c.x; const y = b.y * k + c.y;
      if (k === c.k && l >= 8 && l + b.w * k <= w - 8 && y >= 8 && y + b.h * k <= s.h - 8) return;
      smooth(() => setCam({ k, x: w / 2 - (b.x + b.w / 2) * k, y: s.h / 2 - (b.y + b.h / 2) * k }));
    },
    fit: () => smooth(() => fit()),
  }));

  useLayoutEffect(() => {
    const el = wrap.current;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    if (!window.ResizeObserver) return undefined;
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // Первый показ и развёрнутый экран: читаемо важнее, чем целиком; целиком — кнопкой
  const framed = useRef('');
  useLayoutEffect(() => {
    const key = `${fill}:${size.w > 0}`;
    if (!size.w || framed.current === key) return;
    framed.current = key;
    fit(size.w < 700 ? 0.6 : 0.72);
  }, [size, fill, fit]);

  useEffect(() => {
    const el = wrap.current;
    const wheel = (e) => {
      if (!e.ctrlKey && !e.metaKey && !fill) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.004), { x: e.clientX - r.left, y: e.clientY - r.top });
      else setCam((c) => ({ ...c, x: c.x - (e.shiftKey ? e.deltaY : e.deltaX), y: c.y - (e.shiftKey ? 0 : e.deltaY) }));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [fill]);

  const fingers = useRef(new Map());
  const down = (e) => {
    if (e.button || e.target.closest('.chain-plus, a, input, textarea, select, [data-still]')) return;
    dragged.current = false;
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size > 1) return; // второй палец — щипок, ведёт первый обработчик
    const id = onMove && e.target.closest('[data-link]')?.dataset.link;
    const from = { x: e.clientX, y: e.clientY };
    const { cam: c0, boxes: all } = now.current;
    const box = id && all.get(id);
    let last = null; let pinch = null; let past = false;
    const move = (m) => {
      if (!fingers.current.has(m.pointerId)) return;
      fingers.current.set(m.pointerId, { x: m.clientX, y: m.clientY });
      if (fingers.current.size > 1) {
        const [a, b] = [...fingers.current.values()];
        const r = wrap.current.getBoundingClientRect();
        const mid = { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top }; const far = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        if (pinch) { zoom(far / pinch.far, mid); setCam((c) => ({ ...c, x: c.x + mid.x - pinch.mid.x, y: c.y + mid.y - pinch.mid.y })); }
        pinch = { far, mid }; past = true; dragged.current = true;
        return;
      }
      if (pinch) return; // после щипка оставшийся палец ничего не двигает
      const dx = m.clientX - from.x; const dy = m.clientY - from.y;
      if (!past && Math.hypot(dx, dy) < STEP) return;
      if (!past) { past = true; dragged.current = true; setHold(box ? id : 'pan'); }
      if (box) { last = { x: Math.round(box.x + dx / c0.k), y: Math.round(box.y + dy / c0.k) }; onMove(id, last); }
      else setCam({ ...now.current.cam, x: c0.x + dx, y: c0.y + dy });
    };
    const up = (u) => {
      fingers.current.delete(u.pointerId);
      if (fingers.current.size) return;
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      document.removeEventListener('pointercancel', up);
      setHold(null);
      if (last) onDrop(id, last);
      setTimeout(() => { dragged.current = false; }, 0); // нажатие после перетаскивания уже отсеяно
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
    document.addEventListener('pointercancel', up);
  };
  // Лист с клавиатуры: Alt + стрелки
  const keys = (e) => {
    const id = e.target.closest?.('[data-link]')?.dataset.link;
    const d = { ArrowLeft: [-24, 0], ArrowRight: [24, 0], ArrowUp: [0, -24], ArrowDown: [0, 24] }[e.key];
    if (!d || !e.altKey || !id || !onMove) return;
    e.preventDefault();
    const b = boxes.get(id); const at = { x: b.x + d[0], y: b.y + d[1] };
    onMove(id, at); onDrop(id, at);
  };

  return (
    <div className="chain-board-wrap" ref={wrap} data-grab={hold === 'pan' ? '' : undefined} data-fill={fill ? '' : undefined} onPointerDown={down} onKeyDown={keys}
      onFocus={(e) => { const id = e.target.dataset.link; if (id && e.target.matches(':focus-visible')) showRef.current?.show(id); }}
      onClickCapture={(e) => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); } }}
      onClick={(e) => { if (!e.target.closest('button, [role="button"], [data-still]')) onEmpty?.(); }}
      style={{ backgroundPosition: `${cam.x}px ${cam.y}px` }}>
      <div className="chain-board" data-glide={glide ? '' : undefined} style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.k})` }} {...attrs}>
        {heads.map((h) => <div key={h.key} className="chain-col-h" style={{ left: h.x, top }}>{h.text}</div>)}
        <svg className="chain-threads" aria-hidden="true">
          {threads.map((l) => <path key={l.key} d={l.d} data-kind={l.kind} data-sure={l.shownSure} className={l.cls || undefined} />)}
          {threads.filter((l) => STEPS.includes(l.kind)).map((l) => <path key={`${l.key}>`} d={l.tip} data-kind={l.kind} data-sure={l.shownSure} className={`${l.cls || ''} tip`} />)}
        </svg>
        <svg className="chain-hits">
          {threads.map((l) => (
            <path key={l.key} d={l.d} data-thread={l.key} role="button" tabIndex={0} aria-label={l.say} aria-pressed={l.on}
              onClick={() => onThread(l)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onThread(l); } }}><title>{l.say}</title></path>
          ))}
        </svg>
        {[...boxes].map(([id, b]) => <div key={id} className={`chain-spot${hold === id ? ' held' : ''}`} style={{ left: b.x, top: b.y, height: b.h }}>{node(id)}</div>)}
        <svg className="chain-threads chain-labels" aria-hidden="true">
          {threads.filter((l) => l.text).map((l) => <text key={l.key} x={l.x} y={l.y} textAnchor="middle" dominantBaseline="central" className={l.cls || undefined}>{l.text.split('\n').map((row, i, all) => <tspan key={i} x={l.x} y={l.y + (i - (all.length - 1) / 2) * 14}>{row}</tspan>)}</text>)}
        </svg>
      </div>
      {children}
      <span className="chain-zoom" data-still role="group" aria-label={t('cases.boardZoom')}>
        <button type="button" onClick={() => smooth(() => zoom(1 / 1.2))} aria-label={t('cases.boardZoomOut')}>−</button>
        <button type="button" onClick={() => smooth(() => fit())}>{t('cases.boardFit')}</button>
        <button type="button" onClick={() => smooth(() => zoom(1.2))} aria-label={t('cases.boardZoomIn')}>+</button>
      </span>
    </div>
  );
});
BoardCanvas.displayName = 'BoardCanvas';

export default BoardCanvas;
