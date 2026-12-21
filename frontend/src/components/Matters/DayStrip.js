import React from 'react';
import { useTranslation } from '../../i18n';

const TZ = 5 * 3600000; // Ташкент, без летнего времени
const hm = (ms) => new Date(ms + TZ).toISOString().slice(11, 16);

/** Записи по дням: у каждой — начало и конец по часам. Звонок и работа не пересекаются: таймер на время звонка стоит. */
export const dayStrips = (entries, days = 5) => {
  const byDay = new Map();
  entries.forEach((e) => {
    const from = Date.parse(e.startedAt || e.date);
    const day = new Date(from + TZ).toISOString().slice(0, 10);
    byDay.set(day, [...(byDay.get(day) || []), { id: e.id, from, to: from + e.minutes * 60000, call: Boolean(e.call), paid: Boolean(e.paidApart) }]);
  });
  return [...byDay].sort(([a], [b]) => (a < b ? 1 : -1)).slice(0, days).map(([day, spans]) => {
    const dayStart = Date.parse(`${day}T00:00:00Z`) - TZ;
    // шкала — от часа первой записи до часа последней, но не уже рабочего дня с 9 до 18
    const start = Math.min(dayStart + 9 * 3600000, ...spans.map((s) => s.from - (s.from - dayStart) % 3600000));
    const end = Math.max(dayStart + 18 * 3600000, ...spans.map((s) => Math.ceil((s.to - dayStart) / 3600000) * 3600000 + dayStart));
    return { day, start, end, spans: spans.sort((a, b) => a.from - b.from) };
  });
};

/** Полоса дня: работа бронзой, видеозвонок зелёным; наведение говорит, что звонок учтён один раз. */
export default function DayStrip({ entries, format }) {
  const { t } = useTranslation();
  const strips = dayStrips(entries);
  if (!strips.length) return null;
  const tip = (s) => t(s.paid ? 'matters.stripPaid' : s.call ? 'matters.stripCall' : 'matters.stripWork', { from: hm(s.from), to: hm(s.to) });
  return (
    <div style={{ margin: '4px 0 12px' }}>
      {strips.map(({ day, start, end, spans }) => (
        <div key={day} style={{ display: 'grid', gridTemplateColumns: '64px 1fr', alignItems: 'center', gap: 10, minHeight: 28 }}>
          <span style={{ fontSize: 12.5, color: 'var(--text2)' }}>{format.day(`${day}T12:00:00`)}</span>
          <div role="img" aria-label={spans.map(tip).join('; ')} style={{ position: 'relative', height: 8, borderRadius: 4, background: 'var(--border)' }}>
            {spans.map((s) => (
              <span key={s.id} title={tip(s)} style={{
                position: 'absolute', top: 0, bottom: 0, borderRadius: 4,
                left: `${((s.from - start) / (end - start)) * 100}%`, width: `max(3px, ${((s.to - s.from) / (end - start)) * 100}%)`,
                // оплаченная отдельно — только контур: время было, но в счёт по делу не входит
                background: s.paid ? 'transparent' : s.call ? 'var(--success)' : 'var(--accent)', boxShadow: s.paid ? 'inset 0 0 0 1.5px var(--success)' : undefined,
              }} />
            ))}
          </div>
        </div>
      ))}
      {entries.some((e) => e.call) && (
        <p style={{ margin: '6px 0 0 74px', fontSize: 12.5, color: 'var(--text2)' }}>
          <span style={{ display: 'inline-block', width: 10, height: 8, borderRadius: 4, background: 'var(--accent)', marginRight: 6 }} />{t('matters.stripWorkLegend')}
          {entries.some((e) => e.call && !e.paidApart) && <><span style={{ display: 'inline-block', width: 10, height: 8, borderRadius: 4, background: 'var(--success)', margin: '0 6px 0 14px' }} />{t('matters.stripCallLegend')}</>}
          {entries.some((e) => e.paidApart) && <><span style={{ display: 'inline-block', width: 10, height: 8, borderRadius: 4, boxShadow: 'inset 0 0 0 1.5px var(--success)', margin: '0 6px 0 14px' }} />{t('matters.stripPaidLegend')}</>}
        </p>
      )}
    </div>
  );
}
