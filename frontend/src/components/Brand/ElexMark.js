import React from 'react';

/** Знак elex: строчное «elex», вторая «e» зеркальная. Цвет — цвет текста (на бумаге #1A1A1A, в тёмной теме светлый). */
const ElexMark = ({ height = 32, style }) => (
  <svg viewBox="0 0 552 240" height={height} role="img" aria-label="elex" style={{ display: 'block', color: 'var(--text, #1A1A1A)', ...style }}>
    <g fill="none" stroke="currentColor" strokeWidth="14">
      <path d="M38 140H162A62 62 0 1 0 150.8 175.6" />
      <path d="M210 36V202" />
      <path transform="translate(420 0) scale(-1 1)" d="M38 140H162A62 62 0 1 0 150.8 175.6" />
      <path d="M418 78L514 202M514 78L418 202" />
    </g>
  </svg>
);

export default ElexMark;
