import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from 'react-query';
import { toast } from 'react-toastify';
import AILimitUpsell from '../AILimitUpsell';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import CaseInput from './CaseInput';
import { card, ghostBtn } from './caseUi';

const textBtn = { ...ghostBtn, border: 'none', padding: 0, color: 'var(--text2)' };

/** Новое дело: рассказ и документы сразу уходят на разбор. Папку без ИИ можно создать отдельно. */
const NewCase = ({ onCancel, onFolder }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  // Черновик с главной страницы: человек написал его ещё до входа
  const [text, setText] = useState(() => sessionStorage.getItem('caseDraft') || '');
  const [limit, setLimit] = useState(false);
  useEffect(() => { sessionStorage.removeItem('caseDraft'); }, []);

  const start = useMutation((files) => clientService.cabinet.startCase(text, files), {
    onSuccess: ({ id }) => navigate(`/cases/${id}`),
    onError: (err) => {
      if (err.response?.data?.upgradeTo) setLimit(true);
      else toast.error(err.response?.data?.error || t('cases.sendError'));
    },
  });

  return (
    <section style={{ ...card, padding: 'clamp(20px, 4vw, 34px)', maxWidth: 820, margin: '0 auto' }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 24, fontWeight: 400, color: 'var(--text)' }}>{t('cases.newTitle')}</h2>
      <p style={{ margin: '0 0 22px', fontSize: 15, lineHeight: 1.6, color: 'var(--text2)' }}>{t('cases.newHint')}</p>
      <CaseInput
        text={text} onText={setText} onSubmit={start.mutate} busy={start.isLoading} rows={8} minLength={19}
        label={t('cases.textLabel')} placeholder={t('cases.textPlaceholder')} submitLabel={t('cases.submit')}
      />
      {!text && (
        <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 10 }}>{t('cases.examplesTitle')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {t('cases.examples').map((e) => (
              <button key={e.name} type="button" onClick={() => setText(e.text)} style={{ ...ghostBtn, minHeight: 44, padding: '0 14px', fontSize: 13, color: 'var(--text2)' }}>{e.name}</button>
            ))}
          </div>
        </div>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 24px', marginTop: 16 }}>
        {onCancel && <button type="button" onClick={onCancel} style={textBtn}>{t('cases.backToList')}</button>}
        <button type="button" onClick={onFolder} style={textBtn}>{t('cases.folderOnly')}</button>
      </div>
      <AILimitUpsell open={limit} onClose={() => setLimit(false)} onUpgraded={() => setLimit(false)} />
    </section>
  );
};

export default NewCase;
