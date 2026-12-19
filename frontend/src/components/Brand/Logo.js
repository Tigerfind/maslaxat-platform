import React, { useEffect, useId, useState } from 'react';
import p from './logoPaths';

// Знак «Узел»: две сплетённые реплики — графитовая (клиент) и бронзовая (юрист) — и слово eMaslaXat.
// Цвета берутся из темы. Движение не при загрузке, а по событию: пришёл ответ ИИ, ответил или подключился юрист —
// бронзовая реплика доворачивается и вплетается (.logo-meet-* в styles/glass.css).
const MEET = 'logo:meet';
export const meetLogo = () => window.dispatchEvent(new Event(MEET));

// light: страницы на постоянном светлом фоне (вход, лендинг) не зависят от тёмной темы.
const LIGHT = { '--text': '#1F1E1C', '--accent': '#8A623C' };
const [bx, by, bw, bh] = p.box;
const MASK = { maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 256, height: 256 };
const CUT = { fill: 'none', stroke: '#000', strokeWidth: 26 };

// tile: кабинет юриста — знак на тёмной плашке, чтобы с первого взгляда было видно, в какой роли вошёл человек.
export default function Logo({ height = 30, markOnly = false, light = false, tile = false, style }) {
  const id = useId();
  const [meets, setMeets] = useState(0);
  useEffect(() => {
    const on = () => setMeets((n) => n + 1);
    window.addEventListener(MEET, on);
    return () => window.removeEventListener(MEET, on);
  }, []);
  const shift = tile ? 172 - bw * p.scale : 0; // плашка шире знака, слово сдвигается на разницу
  const width = (markOnly ? bw * p.scale : p.width) + shift;
  const k = tile ? 0.64 : p.scale;
  return (
    <svg
      role="img"
      aria-label="eMaslaXat"
      // два одинаковых класса по очереди: смена имени перезапускает движение
      className={meets ? `logo-meet-${meets % 2 ? 'a' : 'b'}` : undefined}
      viewBox={`0 36 ${width} 172`}
      height={height}
      width={(height * width) / 172}
      style={{ display: 'block', flexShrink: 0, ...(light ? LIGHT : null), ...style }}
    >
      <mask id={`${id}g`} {...MASK}><rect width="256" height="256" fill="#fff" /><path d={p.cutG} {...CUT} /></mask>
      <mask id={`${id}b`} {...MASK}><rect width="256" height="256" fill="#fff" /><path d={p.cutB} {...CUT} /></mask>
      {tile && <rect x="0" y="36" width="172" height="172" rx="34" fill="var(--text)" />}
      <g
        transform={tile ? `translate(${86 - (bx + bw / 2) * k} ${122 - (by + bh / 2) * k}) scale(${k})` : `translate(${-bx * k} ${124 - (by + bh / 2) * k}) scale(${k})`}
        fill="none"
        strokeWidth="16"
        strokeMiterlimit="4"
      >
        <path d={p.shape} stroke={tile ? 'var(--surface)' : 'var(--text)'} mask={`url(#${id}g)`} />
        <g mask={`url(#${id}b)`}>
          <g className="logo-lawyer"><path d={p.shape} pathLength="100" transform={p.turn} stroke={tile ? 'var(--logo-on-tile)' : 'var(--accent)'} /></g>
        </g>
      </g>
      {!markOnly && <path transform={`translate(${p.wordX + shift} 0)`} fill="var(--text)" d={p.word} />}
    </svg>
  );
}
