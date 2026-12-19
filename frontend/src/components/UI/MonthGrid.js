import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from '@mui/icons-material';
import { localeForLanguage } from '../../utils/consultationLocale';
import { useTranslation } from '../../i18n';

const pad = (n) => String(n).padStart(2, '0');
const arrow = { display: 'flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, border: 'none', background: 'none', color: 'var(--text2)', cursor: 'pointer' };

/** Ячейки месяца с понедельника: null — пустая, иначе 'YYYY-MM-DD'. */
export const monthCells = (year, month) => {
  const lead = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${year}-${pad(month + 1)}-${pad(i + 1)}`)];
};

/**
 * Месяц с точками по дням. marks: { 'YYYY-MM-DD': [{ color } | { meet: true }] } — кружок срок, ромб встреча.
 * Нажатие на день с отметками выбирает его, повторное снимает выбор.
 */
const MonthGrid = ({ marks, today, picked, onPick, labelOf }) => {
  const { language } = useTranslation();
  const locale = localeForLanguage(language);
  const [at, setAt] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const move = (step) => setAt(({ y, m }) => ({ y: y + Math.floor((m + step) / 12), m: (m + step + 12) % 12 }));
  const title = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(at.y, at.m, 1)));
  const week = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1 + i))));

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
        <button type="button" onClick={() => move(-1)} aria-label="‹" style={arrow}><ChevronLeft /></button>
        <strong aria-live="polite" style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)' }}>{title}</strong>
        <button type="button" onClick={() => move(1)} aria-label="›" style={arrow}><ChevronRight /></button>
      </div>
      <div className="month-grid">
        {week.map((d) => <span key={d}>{d}</span>)}
        {monthCells(at.y, at.m).map((day, i) => {
          if (!day) return <span key={`e${i}`} />;
          const list = marks[day] || [];
          const cls = [list.length && 'has', day === today && 'today', day === picked && 'picked'].filter(Boolean).join(' ');
          return (
            <button key={day} type="button" className={cls || undefined} disabled={!list.length} aria-pressed={list.length ? day === picked : undefined}
              aria-label={list.length ? labelOf(day, list) : undefined} onClick={() => onPick(day === picked ? '' : day)}>
              {Number(day.slice(8))}
              {list.length > 0 && <i>{list.slice(0, 3).map((mark, k) => <b key={k} className={mark.meet ? 'meet' : undefined} style={{ '--dot': mark.color }} />)}</i>}
            </button>
          );
        })}
      </div>
    </div>
  );
};

export default MonthGrid;
