import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import ElexText from '../Brand/ElexText';
import p from '../Brand/logoPaths';
import './analysisProgress.css';

// Этапы разбора с сервера (caseAnalysisService: read → search → write(part) → check) и где на полосе каждый начинается
const STEPS = ['read', 'search', 'write', 'chain', 'check'];
const START = { read: 4, search: 18, write: 38, chain: 64, check: 86 };
const NEXT = { read: 18, search: 38, write: 64, chain: 86, check: 97 };
const LONG_S = 6 * 60;

const stepOf = (progress) => {
  if (!progress?.stage) return 'read';
  if (progress.stage === 'write' && progress.part && progress.part !== 'title') return 'chain'; // вторая часть — цепь и стороны
  return STEPS.includes(progress.stage) ? progress.stage : 'read';
};
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Живой ход разбора: знак eMaslaXat вертится, полоса внутри этапа ползёт к следующему, но не перескакивает его. */
export default function AnalysisProgress({ startedAt, progress }) {
  const { t } = useTranslation();
  const step = stepOf(progress);
  const since = useRef({ step, at: Date.now() });
  if (since.current.step !== step) since.current = { step, at: Date.now() };
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);

  const inStep = (now - since.current.at) / 1000;
  const pct = START[step] + (NEXT[step] - START[step]) * (1 - Math.exp(-inStep / 40));
  const elapsed = Math.max(0, Math.round((now - new Date(startedAt || now).getTime()) / 1000));
  const n = STEPS.indexOf(step) + 1;

  return (
    <div className="ap" role="status" aria-live="polite">
      <svg className="ap-mark" viewBox="34 34 188 188" fill="none" aria-hidden="true">
        <path className="ours" d={p.shape} />
        <g transform={p.turn}><path className="theirs" d={p.shape} /></g>
      </svg>
      <div className="ap-body">
        <p className="ap-now"><ElexText>{t(`analysisProgress.${step}`)}</ElexText></p>
        <div className="ap-bar" role="progressbar" aria-label={t('analysisProgress.label')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
          <i style={{ width: `${pct}%` }} />
        </div>
        <p className="ap-meta">
          {t('analysisProgress.step', { n, total: STEPS.length })}
          {progress?.found > 0 && <> · {t('analysisProgress.found', { n: progress.found })}</>}
          {' · '}{t('analysisProgress.elapsed', { time: clock(elapsed) })}
          {elapsed < LONG_S && <> · {t('analysisProgress.usual')}</>}
        </p>
        {elapsed >= LONG_S && <p className="ap-long"><ElexText>{t('analysisProgress.long')}</ElexText></p>}
      </div>
    </div>
  );
}
