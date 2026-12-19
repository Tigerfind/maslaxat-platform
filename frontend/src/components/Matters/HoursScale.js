import React from 'react';
import { useTranslation } from '../../i18n';
import { matterFormat } from './matterUi';

/** Линейка часов: сколько потрачено, где прогноз и где потолок, за который счёт не выйдет. */
const HoursScale = ({ minutes, hoursFrom, hoursTo }) => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const limit = hoursTo * 60;
  const full = Math.max(limit, minutes);
  const at = (value) => `${(value / full) * 100}%`;
  const over = minutes > limit;
  return (
    <div role="img" aria-label={t('matters.scale', { spent: f.time(minutes), from: hoursFrom, to: hoursTo })} style={{ margin: '16px 0 4px' }}>
      <div className="hours-scale" style={{ '--hour': `${(60 / full) * 100}%` }}>
        <span className="hours-plan" style={{ left: at(hoursFrom * 60), width: at(limit - hoursFrom * 60) }} />
        <span className="hours-spent" style={{ width: at(Math.min(minutes, limit)) }} />
        {over && <span className="hours-over" style={{ left: at(limit), width: at(minutes - limit) }} />}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, marginTop: 6, fontSize: 12.5, color: 'var(--text2)' }}>
        <span style={over ? { color: 'var(--error)', fontWeight: 600 } : undefined}>{t(over ? 'matters.overBy' : 'matters.spent', { n: f.time(over ? minutes - limit : minutes) })}</span>
        <span>{t('matters.cap', { n: hoursTo })}</span>
      </div>
    </div>
  );
};

export default HoursScale;
