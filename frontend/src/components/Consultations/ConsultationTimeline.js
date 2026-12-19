import React from 'react';
import { useTranslation } from '../../i18n';
import { getConsultationStatus } from '../../utils/consultationPresentation';

/*
  ConsultationTimeline — понятный статус консультации для ОБЕИХ ролей.
  Показывает, где сейчас бронь: Забронирована → Подтверждена → Идёт → Завершена,
  плюс подсказка «что дальше». Отклонённая/отменённая — терминальное состояние.
  props: status, role ('client' | 'lawyer')
*/

const STEPS = ['booked', 'confirmed', 'active', 'done'];

// Статус консультации → индекс активного шага (0..3)
const ConsultationTimeline = ({ consultation, status: legacyStatus, role = 'client' }) => {
  const { t } = useTranslation();
  const presentation = getConsultationStatus(consultation || legacyStatus);
  const status = presentation.status;
  const terminal = presentation.terminal || status === 'unknown';

  if (terminal) return <p className="thread-stage-off">{t(`consultations.${presentation.labelKey}`)}</p>;

  const cur = presentation.step;
  const labels = {
    booked: t('timeline.booked'),
    confirmed: t('timeline.confirmed'),
    active: t('timeline.active'),
    done: t('timeline.done'),
  };
  // Подсказка «что дальше» — своя для клиента и юриста.
  const hint = (() => {
    if (cur === 0) return role === 'lawyer' ? t('timeline.hintLawyerConfirm') : t('timeline.hintClientWait');
    if (cur === 1) return role === 'lawyer' ? t('timeline.hintLawyerStart') : t('timeline.hintClientConfirmed');
    if (cur === 2) return t('timeline.hintActive');
    return t('timeline.hintDone');
  })();

  // Нить идёт через четыре стадии: пройденное сплошной линией, вокруг текущей — петля
  return (
    <div>
      <ol className="thread-stages">
        {STEPS.map((s, i) => (
          <li key={s} className={i < cur ? 'done' : i === cur ? 'now' : undefined} aria-current={i === cur ? 'step' : undefined}>
            {i === cur && <i aria-hidden="true" />}
            <span>{labels[s]}</span>
          </li>
        ))}
      </ol>
      {hint && <p className="thread-stage-hint">{hint}</p>}
    </div>
  );
};

export default ConsultationTimeline;
