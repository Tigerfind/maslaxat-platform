import React, { useRef } from 'react';
import { toast } from 'react-toastify';
import { buzz } from '../../utils/haptics';
import './swipeRow.css';

const REST = 112; // строка задерживается открытой: слово на виду, его можно нажать
const EDGE = 24; // от самого края экрана тянут «назад» в iOS, там не мешаем
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Где строка остановится, когда палец отпустили: full — сработает, open — покажет слово, shut — вернётся. Резкий взмах считается дотянутым. */
export const settle = (x, speed, width) => {
  if (-x > width * 0.5 || (speed < -0.7 && -x > 40)) return 'full';
  return -x > 48 && speed < 0.3 ? 'open' : 'shut';
};

/**
 * Строка, которую можно смахнуть влево. Ромб под ней заполняется по мере движения: дошёл доверху — отпускай, действие сработает.
 * Только для пальца: у мыши и клавиатуры рядом есть обычная кнопка или «ещё». stays — строка остаётся на месте (например, «прочитано»).
 */
const SwipeRow = ({ as: Tag = 'div', className = '', label, danger, stays, off, onSwipe, children }) => {
  const row = useRef(null), body = useRef(null), drag = useRef(null), at = useRef(0);
  const place = (x, smooth) => {
    at.current = x;
    body.current.style.transition = smooth && !calm() ? 'transform .34s cubic-bezier(.2, .9, .25, 1)' : 'none';
    body.current.style.transform = x ? `translateX(${x}px)` : '';
    row.current.style.setProperty('--pull', Math.min(1, -x / (row.current.offsetWidth * 0.5)));
    row.current.toggleAttribute('data-open', x < 0);
  };
  const fire = () => {
    if (stays || calm()) { place(0, true); onSwipe(); return; }
    place(-row.current.offsetWidth, true);
    const box = row.current;
    const gone = box.animate([{ height: `${box.offsetHeight}px`, opacity: 1 }, { height: 0, opacity: 0 }], { duration: 240, delay: 160, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
    gone.onfinish = () => { onSwipe(); gone.cancel(); if (row.current) place(0); }; // отказ сервера вернёт строку на место
  };
  if (off) return <Tag className={className}>{children}</Tag>;
  const end = (e) => {
    const d = drag.current; drag.current = null;
    if (!d?.on) return;
    const state = e.type === 'pointercancel' ? 'shut' : settle(at.current, d.speed, row.current.offsetWidth);
    if (state === 'full') fire(); else place(state === 'open' ? -REST : 0, true);
  };
  return (
    <Tag ref={row} className={`swipe-row ${className}${danger ? ' danger' : ''}`}
      onPointerDown={(e) => { if (e.pointerType !== 'mouse' && e.clientX > EDGE) drag.current = { x: e.clientX, y: e.clientY, from: at.current, t: e.timeStamp, last: e.clientX, speed: 0 }; }}
      onPointerMove={(e) => {
        const d = drag.current; if (!d) return;
        const dx = e.clientX - d.x;
        if (!d.on) {
          if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - d.y) * 1.2) return;
          if (dx > 0 && !d.from) { drag.current = null; return; } // вправо с закрытой строки тянут меню
          d.on = true; d.x = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); return;
        }
        d.speed = (e.clientX - d.last) / Math.max(1, e.timeStamp - d.t); d.last = e.clientX; d.t = e.timeStamp;
        const half = row.current.offsetWidth * 0.5, was = -at.current > half;
        const x = d.from + dx;
        place(x > 0 ? x / 5 : x);
        if (was !== -x > half) buzz('medium');
      }}
      onPointerUp={end} onPointerCancel={end}
      onClickCapture={(e) => { if (at.current && !e.target.closest('.swipe-under')) { e.preventDefault(); e.stopPropagation(); place(0, true); } }}>
      <button type="button" className="swipe-under" tabIndex={-1} aria-hidden="true" onClick={(e) => { e.stopPropagation(); fire(); }}><i /><span>{label}</span></button>
      <div ref={body} className="swipe-body">{children}</div>
    </Tag>
  );
};

/** Действие с возвратом: строку убираем сразу, commit — когда прошло 5 секунд и человек не передумал. Закрыл страницу раньше — ничего не удалено. */
export const withUndo = ({ text, back, commit, undo }) => {
  // свой отсчёт, а не закрытие подсказки: её можно смахнуть раньше, и это не значит «да, удаляй сейчас»
  const timer = commit && setTimeout(commit, 5200);
  toast(({ closeToast }) => (
    <span className="undo-toast">{text}<button type="button" onClick={() => { clearTimeout(timer); undo(); closeToast(); }}>{back}</button></span>
  ), { autoClose: 5000, closeOnClick: false, closeButton: false, pauseOnHover: false, pauseOnFocusLoss: false, position: 'bottom-center' });
};

export default SwipeRow;
