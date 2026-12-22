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
