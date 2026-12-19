import React from 'react';
import { useTranslation } from '../../i18n';
import { field, matterFormat, text2 } from './matterUi';

export const STAGES = ['pretrial', 'first', 'appeal', 'cassation', 'enforcement'];

/** Где дело сейчас: нить из пяти стадий. Юрист выбирает стадию, клиент только видит. */
const StageLine = ({ stage, stageAt, onChange, busy }) => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const at = STAGES.indexOf(stage);
  if (at < 0 && !onChange) return null;
  return (
    <div style={{ marginTop: 14 }}>
      {at >= 0 && (
        <>
          <ol className="stage-line" aria-label={t('stages.title')}>
            {STAGES.map((s, i) => (
              <li key={s} className={i < at ? 'stage-done' : i === at ? 'stage-now' : undefined} aria-current={i === at ? 'step' : undefined}>
                <span>{t(`stages.${s}`)}</span>
              </li>
            ))}
          </ol>
          <p className="stage-caption" style={{ ...text2, marginTop: 6, color: 'var(--text)' }}>
            {t(`stages.${stage}`)}{stageAt && <span style={{ color: 'var(--text2)' }}> · {t('stages.since', { date: f.day(stageAt) })}</span>}
          </p>
        </>
      )}
      {onChange && (
        <label style={{ display: 'block', marginTop: 10, maxWidth: 320 }}>
          <span style={{ display: 'block', marginBottom: 6, fontSize: 13, color: 'var(--text2)' }}>{t('stages.pick')}</span>
          <select style={field} value={stage || ''} disabled={busy} onChange={(e) => onChange(e.target.value)}>
            {!stage && <option value="" disabled>{t('stages.notSet')}</option>}
            {STAGES.map((s) => <option key={s} value={s}>{t(`stages.${s}`)}</option>)}
          </select>
        </label>
      )}
    </div>
  );
};

export default StageLine;
