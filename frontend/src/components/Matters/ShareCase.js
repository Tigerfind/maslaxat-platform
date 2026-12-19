import React from 'react';
import { useMutation, useQueryClient } from 'react-query';
import { toast } from 'react-toastify';
import matterService from '../../services/matterService';
import { useTranslation } from '../../i18n';
import { nearDate } from '../../utils/nearDate';
import { errorText, text2 } from './matterUi';

/** Клиент решает, видит ли юрист материалы дела; рядом — когда юрист открывал их в последний раз. */
const ShareCase = ({ matter: m }) => {
  const { t, language } = useTranslation();
  const cache = useQueryClient();
  const { mutate, isLoading } = useMutation((share) => matterService.act(m.id, 'share', { share }), {
    onSettled: () => cache.invalidateQueries('matters'), onError: (err) => toast.error(errorText(err, t)),
  });
  const nudge = useMutation(() => matterService.act(m.id, 'nudge-case'), {
    onSuccess: () => toast.success(t('matters.nudgeSent')), onError: (err) => toast.error(errorText(err, t)),
  });
  return (
    <>
    <label style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginTop: 14, padding: '12px 0', borderTop: '1px solid var(--border)', cursor: 'pointer' }}>
      <input type="checkbox" checked={m.caseShared} disabled={isLoading} onChange={(e) => mutate(e.target.checked)}
        style={{ width: 22, height: 22, flexShrink: 0, margin: '1px 0 0', accentColor: 'var(--accent)' }} />
      <span style={{ minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 15, color: 'var(--text)' }}>{t('matters.shareCase')}{m.lawyer?.name ? ` · ${m.lawyer.name}` : ''}</span>
        <span style={{ ...text2, display: 'block', fontSize: 13 }}>{t(m.caseShared ? 'matters.shareOn' : 'matters.shareOff')}</span>
        {m.caseShared && <span style={{ display: 'block', marginTop: 4, fontSize: 13, color: m.caseSeenAt ? 'var(--accent)' : 'var(--text3)' }}>
          {m.caseSeenAt ? t('matters.lawyerSaw', { when: nearDate(m.caseSeenAt, language) }) : t('matters.lawyerNotSaw')}
        </span>}
      </span>
    </label>
    {m.canNudge && <button type="button" className="thread-action" disabled={nudge.isLoading || nudge.isSuccess} onClick={() => nudge.mutate()} style={{ margin: '0 0 8px 34px' }}>
      {t(nudge.isSuccess ? 'matters.nudgeSent' : 'matters.nudge')}
    </button>}
    </>
  );
};

export default ShareCase;
