import React, { useState } from 'react';

// Верх шкалы: 1, 2 или 5 на степень десяти, чтобы подписи оси были круглыми.
export const niceMax = (max) => {
  if (!(max > 0)) return 0;
  const pow = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 5, 10].map((k) => k * pow).find((v) => v >= max);
};

const compact = (n, language) => new Intl.NumberFormat(language, { notation: 'compact', maximumFractionDigits: 1 }).format(n);

/**
 * Столбцы по месяцам: шкала слева, один акцентный столбец (выбранный, по умолчанию последний),
 * остальные нейтральные. Значение выбранного месяца читается над графиком: работает от наведения,
 * касания и с клавиатуры. Если все значения нулевые, столбцы не рисуем, а пишем emptyText.
 * rows: [{ month: 'YYYY-MM', value, note }]
 */
const MonthBars = ({ rows = [], format = String, emptyText, language = 'ru', label, height = 168 }) => {
  const [picked, setPicked] = useState(null);
  const top = niceMax(Math.max(0, ...rows.map((r) => Number(r.value) || 0)));
  if (!top) return <div style={{ padding: '32px 0', color: 'var(--text2)', fontSize: 14 }}>{emptyText}</div>;

  const active = picked ?? rows.length - 1;
  const monthName = (key, month) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)) - 1, 1).toLocaleDateString(language, { month });
  const row = rows[active];

  return (
    <div role="group" aria-label={label}>
      <div aria-live="polite" style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 24, lineHeight: '32px', fontWeight: 600, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{format(row.value)}</div>
        <div style={{ fontSize: 13, color: 'var(--text2)' }}>{monthName(row.month, 'long')}{row.note ? ` · ${row.note}` : ''}</div>
      </div>
      <div style={{ display: 'flex', gap: 12 }}>
        <div aria-hidden style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', height, fontSize: 11, color: 'var(--text3)', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
          <span>{compact(top, language)}</span><span>{compact(top / 2, language)}</span><span>0</span>
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div onMouseLeave={() => setPicked(null)} style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height, borderBottom: '1px solid var(--border-strong)', backgroundImage: 'linear-gradient(var(--border) 1px, transparent 1px)', backgroundSize: '100% 50%' }}>
            {rows.map((r, i) => (
              <button key={r.month} type="button" aria-label={`${monthName(r.month, 'long')}: ${format(r.value)}`} aria-pressed={i === active}
                onMouseEnter={() => setPicked(i)} onFocus={() => setPicked(i)} onClick={() => setPicked(i)}
                style={{ flex: 1, height: '100%', padding: 0, border: 0, background: 'transparent', display: 'flex', alignItems: 'flex-end', justifyContent: 'center', cursor: 'pointer' }}>
                <span style={{ width: '100%', maxWidth: 48, height: `${Math.max((Number(r.value) || 0) / top * 100, 1)}%`, borderRadius: '4px 4px 0 0', background: i === active ? 'var(--accent)' : 'var(--border-strong)', transition: 'background-color .15s' }} />
              </button>
            ))}
          </div>
          <div aria-hidden style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            {rows.map((r, i) => <span key={r.month} style={{ flex: 1, textAlign: 'center', fontSize: 12, color: i === active ? 'var(--text)' : 'var(--text3)' }}>{monthName(r.month, 'short')}</span>)}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MonthBars;
