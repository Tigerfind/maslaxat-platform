import { buzz } from './haptics';

/**
 * Один жест на всё приложение: окно тянут вниз, переписку — вправо, и оно уходит за пальцем.
 * Закрываем тем же, чем и без жеста: кнопкой [data-close] или Escape — окно само решает, можно ли ему закрыться.
 */
const SHEET = '.MuiDialog-paper:not(.MuiDialog-paperFullScreen, .ring), .meet-chat, .talk';
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Отпустили палец: уходит от взмаха или после трети размера, обратный взмах возвращает. */
export const leaves = (path, speed, size) => (Math.abs(speed) > 0.45 ? speed > 0 : path > Math.min(size / 3, 160));

// Под пальцем то, что само двигается: ползунок или список, который ещё не прокручен до начала
const busy = (el, sheet, side) => {
  if (el.closest('input[type="range"], [role="slider"], .swipe-row')) return true;
  for (let n = el; n; n = n.parentElement) {
    if (side ? n !== sheet && n.scrollLeft > 0 : n.scrollTop > 0) return true;
    if (n === sheet) break;
  }
  return false;
};

export const startSheetPull = () => {
  let d = null;
  const put = (el, side, px, smooth) => {
    el.style.transition = smooth && !calm() ? 'transform .28s cubic-bezier(.2, .9, .25, 1)' : 'none';
    el.style.transform = px ? `translate3d(${side ? `${px}px, 0` : `0, ${px}px`}, 0)` : 'translate3d(0, 0, 0)';
  };
  const rest = (el) => { el.style.transition = ''; el.style.transform = ''; };
  const move = (e) => {
    if (!d) return;
    if (e.touches.length !== 1) { if (d.on) end(e); d = null; return; }
    const { clientX, clientY } = e.touches[0];
    const along = d.side ? clientX - d.x : clientY - d.y, across = d.side ? clientY - d.y : clientX - d.x;
    if (!d.on) {
      if (Math.max(Math.abs(along), Math.abs(across)) < 8) return;
      if (along < Math.abs(across) * 1.3 || !e.cancelable || String(window.getSelection?.() || '')) { d = null; return; }
      d.on = true;
    }
    e.preventDefault();
    const path = Math.max(0, along - 8), past = leaves(path, 0, d.size);
    d.speed = (path - d.path) / Math.max(1, e.timeStamp - d.t); d.path = path; d.t = e.timeStamp;
    if (past !== d.past) { d.past = past; buzz(); } // отсюда окно уйдёт само
    put(d.el, d.side, path, false);
  };
  const end = (e) => {
    const was = d; d = null;
    if (!was?.on) return;
    const { el, side, size } = was;
    if (e.type !== 'touchend' || !leaves(was.path, e.timeStamp - was.t > 90 ? 0 : was.speed, size)) { put(el, side, 0, true); setTimeout(() => rest(el), 300); return; }
    put(el, side, size + 40, true);
    const button = el.querySelector('[data-close]');
    setTimeout(() => {
      if (button) button.click(); else el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      setTimeout(() => { if (el.isConnected && !/opacity: 0/.test(el.parentNode.getAttribute('style') || '')) { put(el, side, 0, true); setTimeout(() => rest(el), 300); } }, 250); // окно отказалось закрыться
    }, calm() ? 0 : 180);
  };
  document.addEventListener('touchstart', (e) => {
    const el = e.touches.length === 1 && e.target.closest?.(SHEET);
    const side = Boolean(el && el.matches('.talk'));
    d = null;
    if (!el || (!side && window.innerWidth > 860) || busy(e.target, el, side)) return;
    const { clientX: x, clientY: y } = e.touches[0];
    d = { el, side, x, y, size: side ? el.offsetWidth : el.offsetHeight, path: 0, t: e.timeStamp, speed: 0, past: false };
  }, { passive: true });
  document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
};
