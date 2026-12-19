import React from 'react';
import { useTranslation } from '../../i18n';

const STEPS = ['ask', 'dossier', 'talk', 'lawyer'];

/** Путь человека на платформе одной нитью: вопрос ИИ → досье по делу → час с юристом → юрист ведёт дело. step — где он сейчас (0–3). */
const PathLine = ({ step = 0 }) => {
  const { t } = useTranslation();
  return (
    <ol className="thread-stages" aria-label={t('path.title')}>
      {STEPS.map((s, i) => (
        <li key={s} className={i < step ? 'done' : i === step ? 'now' : undefined} aria-current={i === step ? 'step' : undefined}>
          {i === step && <i aria-hidden="true" />}
          <span>{t(`path.${s}`)}</span>
        </li>
      ))}
    </ol>
  );
};

export default PathLine;
