import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from 'react-query';
import { toast } from 'react-toastify';
import lawyerService from '../../services/lawyerService';
import { useTranslation } from '../../i18n';
import TranscriptLink from '../../components/Call/TranscriptLink';
import { tellNews } from '../../utils/news';

/** Конец встречи: пока всё свежо, юрист пишет итог клиенту и может предложить вести дело. */
const CallOver = ({ consultation: c, seconds, lawyer }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const send = useMutation(() => lawyerService.consultation.saveSummary(c.id, text.trim()), {
    onSuccess: () => tellNews(), onError: (err) => toast.error(err.response?.data?.error || t('common.error')),
  });
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <div className="meet meet-page"><main className="meet-over">
      <h1>{t('trip.over')}</h1>
      <p className="dim" style={{ marginTop: 8 }}>{t('trip.spoke', { time })}</p>
      <p><TranscriptLink id={c.id} className="meet-link" /></p>
      {!lawyer && <>
        <p style={{ marginTop: 22 }}>{t('trip.clientNext')}</p>
        <div className="meet-row-do">
          <button type="button" className="meet-go" onClick={() => navigate(`/consultations/${c.id}`)}>{t('trip.openResult')}</button>
        </div>
      </>}
      {lawyer && !send.isSuccess && <form onSubmit={(e) => { e.preventDefault(); send.mutate(); }} style={{ marginTop: 26 }}>
        <label htmlFor="call-summary">{t('trip.summaryAsk')}</label>
        <textarea id="call-summary" rows={5} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} aria-describedby="call-summary-hint" autoFocus />
        <p id="call-summary-hint" className="dim" style={{ marginTop: 8, fontSize: 14 }}>{t('trip.summaryHint')}</p>
        <div className="meet-row-do">
          <button type="submit" className="meet-go" disabled={!text.trim() || send.isLoading}>{t('trip.summarySend')}</button>
          <button type="button" className="meet-link" onClick={() => navigate('/lawyer/consultations')}>{t('trip.summaryLater')}</button>
        </div>
      </form>}
      {lawyer && send.isSuccess && <>
        <p role="status" style={{ marginTop: 22 }}>{t('trip.summarySent')}. {t('trip.leadHint')}</p>
        <div className="meet-row-do">
          <button type="button" className="meet-go" onClick={() => navigate('/lawyer/matters', { state: { consultationId: c.id } })}>{t('trip.lead')}</button>
          <button type="button" className="meet-link" onClick={() => navigate('/lawyer/dashboard')}>{t('videoCall.done')}</button>
        </div>
      </>}
    </main></div>
  );
};

export default CallOver;
