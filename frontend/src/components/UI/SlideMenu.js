import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from '../../i18n';
import { buzz } from '../../utils/haptics';
import { backSwipe } from '../../utils/native';
import './slideMenu.css';

/**
 * Меню под страницей: страница едет вправо за пальцем и остаётся у края стеклянным листом, меню открывается под ней.
 * Двигаем сам #root, а не страницу внутри: человек выбрал раздел — страница сменилась, а лист продолжает закрываться.
 */
const calm = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const page = () => document.getElementById('root');
let at = 0; // насколько страница отъехала, px
let parked; // когда убрать с #root всё, что нужно только в движении

// Пока меню открыто, ромбы страницы съезжают на нить по краю листа (slideMenu.css), и она прерывается в них, чтобы не перечеркнуть
const gaps = (root) => {
  const { top, left, height } = root.getBoundingClientRect();
  const knots = [...root.querySelectorAll('.on-thread > *, .thread-nodes > li, .money-path li, .ask-row')].flatMap((el) => {
    const s = getComputedStyle(el, '::before'), r = el.getBoundingClientRect(), half = parseFloat(s.height) / 2;
    const y = r.top - top + parseFloat(s.top) + half;
    const own = s.content !== 'none' && el.checkVisibility?.() !== false && Math.abs(r.left - left + parseFloat(s.left) + half - 18.75) < 2;
    return own && y > 0 && y < height && Math.abs(y - height / 2) > 16 ? [[y - half * 1.42, y + half * 1.42]] : []; // середину занимает ромб самой нити
  }).sort((a, b) => a[0] - b[0]);
  return knots.length ? `linear-gradient(#000 0, ${knots.map(([a, b]) => `#000 ${a}px, transparent ${a}px, transparent ${b}px, #000 ${b}px`).join(', ')})` : 'none';
};

// past: дальше этой точки меню откроется само — узел на нити вырастает вместе с откликом телефона
const place = (x, width, smooth, past = x > 0) => {
  const root = page();
  if (!root) return;
  const menu = document.querySelector('.slide-menu');
  if (x === 0 && at === 0) return; // уже закрывается или закрыто
  clearTimeout(parked);
  at = x;
  const move = smooth && !calm();
  if (x > 0 && !root.hasAttribute('data-slide')) { root.style.setProperty('--gaps', gaps(root)); root.setAttribute('data-slide', ''); }
  root.toggleAttribute('data-nit', x > 0);
  root.toggleAttribute('data-go', past);
  root.style.transition = move ? '' : 'none';
  root.style.transform = `translate3d(${x}px, 0, 0)`;
  if (menu) {
    menu.toggleAttribute('data-shown', true);
    menu.toggleAttribute('data-drag', !move);
    menu.style.setProperty('--out', width ? Math.min(1, x / width) : 0);
  }
  if (x === 0) {
    parked = setTimeout(() => {
      root.removeAttribute('data-slide'); root.style.removeProperty('--gaps'); root.style.transform = ''; root.style.transition = '';
      document.querySelector('.slide-menu')?.removeAttribute('data-shown');
    }, move ? 420 : 0);
  }
};

/** Где страница остановится, когда палец отпустили: взмах решает сам, без взмаха хватает трети пути в любую сторону. */
export const opens = (x, speed, width, was) => (Math.abs(speed) > 0.35 ? speed > 0 : x > width * (was ? 0.67 : 0.33));

// Под пальцем то, что само ездит вбок: ползунок, открытая строка списка, уже прокрученный ряд
const busy = (el, open) => {
  if (el.closest('input[type="range"], [role="slider"], .swipe-row[data-open]') || (open && el.closest('.swipe-row'))) return true;
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(n).overflowX) && (open || n.scrollLeft > 0)) return true;
  }
  return false;
};

const SlideMenu = ({ id, open, onOpen, onClose, className = '', children }) => {
  const { t } = useTranslation();
  const menu = useRef(null), body = useRef(null), now = useRef({});
  now.current = { open, onOpen, onClose };
  const width = () => body.current?.offsetWidth || 0;

  useEffect(() => {
    const root = page();
    if (!open) { place(0, width(), true); return undefined; }
    const before = document.activeElement;
    before?.blur?.(); // клавиатура уходит вместе со страницей
    place(width(), width(), true);
    root?.setAttribute('inert', '');
    body.current.focus({ preventScroll: true });
    const refit = () => place(width(), width());
    const key = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) now.current.onClose(); };
    window.addEventListener('resize', refit);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('resize', refit);
      window.removeEventListener('keydown', key);
      root?.removeAttribute('inert');
      if (before?.isConnected && !before.matches('input, textarea')) before.focus?.({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => { backSwipe(false); return () => { place(0, 0, true); backSwipe(true); }; }, []); // страница сменилась при открытом меню — лист доезжает; без меню свайп от края снова «назад»

  useEffect(() => {
    let d = null, under = null;
    // Слушаем то, чего коснулись: если страница догрузилась и убрала это место, палец всё равно ведёт меню
    const listen = (el) => {
      under?.removeEventListener('touchmove', move); under?.removeEventListener('touchend', end); under?.removeEventListener('touchcancel', end);
      under = el;
      el?.addEventListener('touchmove', move, { passive: false }); el?.addEventListener('touchend', end); el?.addEventListener('touchcancel', end);
    };
    const start = (e) => {
      const isOpen = now.current.open;
      d = null;
      if (e.touches.length !== 1 || !(isOpen ? menu.current : page())?.contains(e.target) || busy(e.target, isOpen)) return;
      const { clientX: x, clientY: y } = e.touches[0];
      listen(e.target);
      d = { x, y, from: isOpen ? width() : 0, last: x, t: e.timeStamp, speed: 0 };
    };
    const move = (e) => {
      if (!d) return;
      if (e.touches.length !== 1) { if (d.on) end(); d = null; return; }
      const { clientX: x, clientY: y } = e.touches[0];
      const dx = x - d.x;
      if (!d.on) {
        if (Math.max(Math.abs(dx), Math.abs(y - d.y)) < 8) return;
        // вниз и вверх — прокрутка; закрытое меню тянут только вправо, открытое — только влево; выделение текста не трогаем
        if (Math.abs(dx) < Math.abs(y - d.y) * 1.3 || dx > 0 === d.from > 0 || !e.cancelable || String(window.getSelection?.() || '')) { d = null; return; }
        d.on = true; d.x += Math.sign(dx) * 8; // телефон был занят и прислал движение поздно — путь пальца всё равно засчитан
      }
      e.preventDefault();
      if (x !== d.last) { d.speed = (x - d.last) / Math.max(1, e.timeStamp - d.t); d.last = x; d.t = e.timeStamp; d.paused = e.timeStamp; }
      const was = opens(at, 0, width(), now.current.open);
      const to = Math.max(1, Math.min(width(), d.from + x - d.x));
      place(to, width(), false, opens(to, 0, width(), now.current.open));
      if (was !== opens(at, 0, width(), now.current.open)) buzz(); // отсюда страница доедет сама
    };
    const end = (e) => {
      const up = e?.type === 'touchend' && e.changedTouches?.[0];
      if (d && up) move({ touches: [up], timeStamp: e.timeStamp, cancelable: true, preventDefault() {} }); // где палец поднялся на самом деле
      const was = d; d = null;
      if (!was?.on) return;
      const held = e && e.timeStamp - was.paused > 90; // палец остановился и только потом поднялся — это не взмах
      const go = opens(at, held ? 0 : was.speed, width(), now.current.open);
      place(go ? width() : 0, width(), true);
      if (go !== now.current.open) (go ? now.current.onOpen : now.current.onClose)();
    };
    const keep = () => {}; // Android решает, слать ли движения пальца странице, уже в момент касания: слушатель должен быть заранее
    document.addEventListener('touchstart', start, { passive: true });
    document.addEventListener('touchmove', keep, { passive: false });
    return () => { document.removeEventListener('touchstart', start); document.removeEventListener('touchmove', keep); listen(null); };
  }, []);

  return createPortal(
    <div ref={menu} id={id} className="slide-menu" role="dialog" aria-modal="true" aria-label={t('nav.menu')} aria-hidden={!open}>
      <div ref={body} className={`slide-menu-body ${className}`} tabIndex={-1}>{children}</div>
      {/* полоска страницы у края: нажал — меню закрылось */}
      <button type="button" className="slide-back" onClick={onClose} aria-label={t('common.close')} />
    </div>, document.body);
};

export default SlideMenu;
