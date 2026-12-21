import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { text2 } from './matterUi';
import { useTranslation } from '../../i18n';

const KEY = 'desktopHintHidden';

/** Строка про программу для компьютера: только когда есть что считать и человек за компьютером; «Скрыть» — навсегда. */
const DesktopHint = ({ show }) => {
  const { t } = useTranslation();
  const [hidden, setHidden] = useState(() => localStorage.getItem(KEY) === '1');
  const computer = typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches;
  if (!show || hidden || !computer) return null;
  const hide = () => { localStorage.setItem(KEY, '1'); setHidden(true); };
  return (
    <p style={{ ...text2, fontSize: 14, margin: '20px 0 0', display: 'flex', flexWrap: 'wrap', gap: '4px 14px', alignItems: 'baseline' }}>
      <span>{t('matters.desktopHint')} <Link to="/desktop" style={{ color: 'var(--accent-dark)', textUnderlineOffset: 3 }}>{t('matters.desktopLink')}</Link></span>
      <button type="button" onClick={hide} style={{ border: 0, background: 'none', padding: 0, font: 'inherit', fontSize: 13, color: 'var(--text3)', cursor: 'pointer', textDecoration: 'underline', textUnderlineOffset: 3 }}>{t('matters.desktopHide')}</button>
    </p>
  );
};

export default DesktopHint;
