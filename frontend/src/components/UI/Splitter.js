import React, { useLayoutEffect, useRef } from 'react';
import './splitter.css';

/**
 * Граница колонки: стоит внутри колонки, ширину которой меняет. edge — с какой стороны стоит ('left' | 'right').
 * Ширина живёт в переменной --w-<name> на корне: пока тянут, страница не перерисовывается. Двойной щелчок и Home — как было.
 * keep — сколько места оставить соседям.
 */
export default function Splitter({ name, edge, min, max = Infinity, keep, label }) {
  const ref = useRef(null);
  const key = `split:${name}`;
  const root = document.documentElement.style;

  const now = () => Math.round(ref.current.parentElement.getBoundingClientRect().width);
  const tell = () => ref.current.setAttribute('aria-valuenow', now());
  const set = (px) => {
    const top = Math.max(min, Math.min(max, ref.current.parentElement.parentElement.clientWidth - keep));
    root.setProperty(`--w-${name}`, `${Math.round(Math.min(top, Math.max(min, px)))}px`);
    tell();
  };
  const save = () => localStorage.setItem(key, root.getPropertyValue(`--w-${name}`));
  const reset = () => { root.removeProperty(`--w-${name}`); localStorage.removeItem(key); tell(); };

  useLayoutEffect(() => {
    const was = parseInt(localStorage.getItem(key), 10);
    if (was > 0) root.setProperty(`--w-${name}`, `${was}px`);
    tell();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const way = edge === 'right' ? 1 : -1;
  const onPointerDown = (e) => {
    if (e.button) return;
    e.preventDefault();
    const el = e.currentTarget;
    const from = e.clientX;
    const width = now();
    let moved = false;
    el.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    const move = (m) => { moved = true; set(width + (m.clientX - from) * way); };
    const end = () => { el.removeEventListener('pointermove', move); el.removeEventListener('lostpointercapture', end); if (moved) save(); };
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', end);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Home') { e.preventDefault(); reset(); return; }
    const step = { ArrowLeft: -24, ArrowRight: 24 }[e.key];
    if (!step) return;
    e.preventDefault();
    set(now() + step * way);
    save();
  };
  return (
    <div ref={ref} className={`splitter ${edge}`} role="separator" aria-orientation="vertical" aria-label={label} aria-valuemin={min} tabIndex={0} title={label}
      onPointerDown={onPointerDown} onKeyDown={onKeyDown} onDoubleClick={reset} />
  );
}
