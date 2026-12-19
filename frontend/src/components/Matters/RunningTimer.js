import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import matterService from '../../services/matterService';
import { useTranslation } from '../../i18n';
import { useElapsed } from './MatterCard';

/** Идущий таймер в шапке юриста: чтобы не забыть его, уйдя на другую страницу. */
const RunningTimer = () => {
  const { t } = useTranslation();
  const [matter, setMatter] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => matterService.list().then((list) => alive && setMatter(list.find((m) => m.running) || null)).catch(() => {});
    load();
    const timer = setInterval(load, 60000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  const { clock } = useElapsed(matter?.running);
  if (!matter) return null;
  return (
    <Link className="run-timer" to="/lawyer/matters" title={matter.title} aria-label={t('matters.timerFor', { title: matter.title, clock })}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '0 12px', border: '1px solid var(--accent)', borderRadius: 'var(--radius)', fontSize: 14, fontVariantNumeric: 'tabular-nums', color: 'var(--text)', textDecoration: 'none', opacity: matter.running.pausedAt ? 0.6 : 1 }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)' }} />{clock}
    </Link>
  );
};

export default RunningTimer;
