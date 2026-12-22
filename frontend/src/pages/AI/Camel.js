import React, { useEffect, useState } from 'react';
import './camel.css';

/** Верблюжонок elex: sit — сидит на поле в пустом чате, read — листает бумаги, пока elex думает. Для читалки его нет. */
export default function Camel({ pose }) {
  return <span className={`camel camel-${pose}`} aria-hidden="true" />;
}

const LEAVE_MS = 3000; // столько же длится camelLeave в camel.css

/**
 * Место верблюжонка справа от хода работы. Пока show — листает; пошёл ответ — встаёт, берёт листы и уходит за край.
 * keep держит пустое место, когда он уже ушёл: строка хода не сжимается и текст под ней не прыгает.
 */
export function CamelSeat({ show, keep = false }) {
  const [act, setAct] = useState(null); // read | leave | gone
  useEffect(() => {
    if (show) { setAct('read'); return undefined; }
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setAct((now) => (now === 'read' && !still ? 'leave' : now && 'gone'));
    const id = setTimeout(() => setAct((now) => now && 'gone'), LEAVE_MS);
    return () => clearTimeout(id);
  }, [show]);
  if (!act || (act === 'gone' && !keep)) return null;
  return (
    <span className="camel-way" aria-hidden="true">
      <span>
        {act !== 'gone' && <Camel key="read" pose={act === 'leave' ? 'read camel-off' : 'read'} />}
        {act === 'leave' && <Camel key="leave" pose="leave" />}
      </span>
    </span>
  );
}

/** Значок elɘx, пока рядом верблюжонок: лист ответа с ромбом вместо логотипа. Когда показать, решает camel.css. */
export const SheetMark = () => (
  <svg className="ai-sheet" viewBox="0 0 22 22" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round">
    <path d="M5 2.5h8.5l4 4v13H5z M13.5 2.5v4h4" /><path d="M11.2 9.2l2.9 2.9-2.9 2.9-2.9-2.9z" fill="currentColor" stroke="none" />
  </svg>
);
