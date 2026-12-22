import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import ElexText from '../Brand/ElexText';
import p from '../Brand/logoPaths';
import './analysisProgress.css';

// Этапы разбора с сервера (caseAnalysisService: read → search → write(part) → check) и где на полосе каждый начинается
// Документ проверяется без цепи: четыре этапа
const KINDS = {
  case: { steps: ['read', 'search', 'write', 'chain', 'check'], start: [4, 18, 38, 64, 86] },
  doc: { steps: ['read', 'search', 'write', 'check'], start: [4, 20, 45, 82] },
};
const LONG_S = 6 * 60;

const stepOf = (progress, steps) => {
  if (!progress?.stage) return 'read';
  if (progress.stage === 'write' && ['chain', 'effort'].includes(progress.part) && steps.includes('chain')) return 'chain'; // вторая часть разбора — цепь и стороны
  return steps.includes(progress.stage) ? progress.stage : 'read';
};
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Живой ход разбора: знак eMaslaXat вертится, полоса внутри этапа ползёт к следующему, но не перескакивает его. */
export default function AnalysisProgress({ startedAt, progress, kind = 'case' }) {
  const { t } = useTranslation();
  const { steps, start } = KINDS[kind];
  const step = stepOf(progress, steps);
  const since = useRef({ step, at: Date.now() });
  if (since.current.step !== step) since.current = { step, at: Date.now() };
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);

  const inStep = (now - since.current.at) / 1000;
  const n = steps.indexOf(step) + 1;
  const from = start[n - 1];
  const to = start[n] ?? 97;
  const pct = from + (to - from) * (1 - Math.exp(-inStep / 40));
  const elapsed = Math.max(0, Math.round((now - new Date(startedAt || now).getTime()) / 1000));
  const refs = progress?.refs || [];

  return (
    <div className="ap" role="status" aria-live="polite">
      <svg className="ap-mark" viewBox="34 34 188 188" fill="none" aria-hidden="true">
        <path className="ours" d={p.shape} />
        <g transform={p.turn}><path className="theirs" d={p.shape} /></g>
      </svg>
      <div className="ap-body">
        <p className="ap-now"><ElexText>{t(`analysisProgress.${kind === 'doc' && step === 'write' ? 'writeDoc' : step}`)}</ElexText></p>
        <div className="ap-bar" role="progressbar" aria-label={t('analysisProgress.label')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
          <i style={{ width: `${pct}%` }} />
        </div>
        <p className="ap-meta">
          {t('analysisProgress.step', { n, total: steps.length })}
          {progress?.found > 0 && <> · {t('analysisProgress.found', { n: progress.found })}</>}
          {' · '}{t('analysisProgress.elapsed', { time: clock(elapsed) })}
          {elapsed < LONG_S && <> · {t('analysisProgress.usual')}</>}
        </p>
        {refs.length > 0 && <p className="ap-refs">{t('analysisProgress.refs')} {refs.join(' · ')}</p>}
        {elapsed >= LONG_S && <p className="ap-long"><ElexText>{t('analysisProgress.long')}</ElexText></p>}
      </div>
    </div>
  );
}
