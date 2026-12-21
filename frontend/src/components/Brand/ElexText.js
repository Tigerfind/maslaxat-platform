import React from 'react';

// Слово elex по картинке владельца (20.12.2026): прямые и круг, вторая e — зеркало первой. Цвет и размер берёт у текста рядом.
const E = 'M170.5 157H13M170.4 168A78.5 82 0 1 0 162.3 201';

export function ElexWord() {
  return (
    <svg role="img" aria-label="elex" viewBox="2 0 625 254" fill="none" stroke="currentColor" strokeWidth="23"
      style={{ height: '0.76em', width: '1.87em', fontSize: 'inherit', display: 'inline-block', overflow: 'visible' }}>
      <path d={E} />
      <path d="M230 0V254" />
      <path d={E} transform="matrix(-1 0 0 1 459 0)" />
      <path d="M474 74H502L627 254H598ZM594 74H622L498 254H469Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

// Ставит знак на место первого слова elex/elɘx (всегда с маленькой) в переводе; дальше может идти текст самого человека, его не трогаем.
export default function ElexText({ children }) {
  const at = children.search(/el[eɘ]x/);
  if (at < 0) return children;
  return <span>{children.slice(0, at)}<ElexWord />{children.slice(at + 4)}</span>;
}
