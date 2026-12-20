import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from 'react-query';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import AILimitUpsell from '../AILimitUpsell';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import CaseInput from './CaseInput';
import { card, ghostBtn } from './caseUi';
import { caseTitleFrom } from '../../pages/AI/aiFormat';
import { openStage } from '../../utils/clientStage';
import { tellNews } from '../../utils/news';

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

  // Человек часто уже всё рассказал ИИ: беседа становится делом одним нажатием
  const userId = useSelector((s) => s.auth.user?.id);
  const { data: chats } = useQuery(['menu-chats', userId], clientService.aiChat.getConversations, { enabled: Boolean(userId), staleTime: 30000, retry: false });
  const told = (Array.isArray(chats) ? chats : []).filter((c) => c.title && !c.clientCase).slice(0, 4);
  const take = useMutation((chat) => clientService.cabinet.createCase({ title: caseTitleFrom(chat.title) || t('cases.newTitle'), conversationId: chat.id, status: 'collecting_documents' }), {
    onSuccess: ({ id }) => { openStage('case'); tellNews(); navigate(`/cases/${id}`); },
    onError: (err) => toast.error(err.response?.data?.error || t('common.error')),
  });

  return (
    <section style={{ ...card, padding: 'clamp(20px, 4vw, 34px)', maxWidth: 820, margin: '0 auto' }}>
      <h2 style={{ margin: '0 0 8px', fontSize: 24, fontWeight: 400, color: 'var(--text)' }}>{t('cases.newTitle')}</h2>
      <p style={{ margin: '0 0 22px', fontSize: 15, lineHeight: 1.6, color: 'var(--text2)' }}>{t('cases.newHint')}</p>
      {told.length > 0 && !text && (
        <div className="from-chat">
          <h3>{t('trip.told')}</h3>
          <p>{t('trip.toldHint')}</p>
          {told.map((c) => <button key={c.id} type="button" disabled={take.isLoading} onClick={() => take.mutate(c)} title={c.title}><span>{caseTitleFrom(c.title)}</span><i>{t('trip.take')}</i></button>)}
          <h3 style={{ marginTop: 24 }}>{t('trip.orTell')}</h3>
        </div>
      )}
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
