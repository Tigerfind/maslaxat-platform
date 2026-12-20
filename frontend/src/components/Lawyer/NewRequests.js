import React, { useState } from 'react';
import { useMutation } from 'react-query';
import { toast } from 'react-toastify';
import lawyerService from '../../services/lawyerService';
import { useTranslation } from '../../i18n';
import { nearDate } from '../../utils/nearDate';
import { tellNews } from '../../utils/news';

/** Новые записи на встречу — первым делом дня: кто, когда и о чём; ответить можно здесь же. */
const Request = ({ item: r, greeting, onDone }) => {
  const { t, language } = useTranslation();
  const [mode, setMode] = useState(null); // accept | reject
  const [text, setText] = useState('');
  const send = useMutation(() => (mode === 'accept' ? lawyerService.consultation.acceptConsultationRequest(r.id, text.trim()) : lawyerService.consultation.rejectConsultationRequest(r.id, text.trim())), {
    onSuccess: () => { toast.success(t(mode === 'accept' ? 'trip.accepted' : 'lawyerPanel.requestRejected')); tellNews(); onDone(); },
    onError: () => toast.error(t(mode === 'accept' ? 'lawyerPanel.acceptError' : 'lawyerPanel.rejectError')),
  });
  const open = (next) => { setMode(next); setText(next === 'accept' ? greeting || '' : ''); };
  const asked = (Array.isArray(r.problems) && r.problems.length ? r.problems : [r.question]).map((p) => (typeof p === 'string' ? p : p?.text)).filter(Boolean);
  const when = r.scheduledStartAt || (r.preferredDate && `${r.preferredDate}T${r.preferredTime || '00:00'}`);
  return (
    <li className="ask-row">
      <p className="ask-when">{when && nearDate(when, language)} · {t(r.consultationType === 'video' || r.type === 'video' ? 'lawyerPanel.typeVideo' : 'lawyerPanel.typeChat')}{r.duration ? ` · ${r.duration} ${t('booking.min')}` : ''}{Number(r.price) > 0 ? ` · ${Number(r.price).toLocaleString('ru-RU')} ${t('lawyerPanel.sum')}` : ''}</p>
      <h3>{r.client?.name || t('lawyerPanel.clientFallback')}</h3>
      {asked.map((x) => <p key={x} className="ask-text">{x}</p>)}
      {mode ? (
        <form onSubmit={(e) => { e.preventDefault(); send.mutate(); }}>
          <label htmlFor={`ask-${r.id}`}>{t(mode === 'accept' ? 'trip.greetLabel' : 'trip.refuseLabel')}</label>
          <textarea id={`ask-${r.id}`} rows={2} autoFocus maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder={t(mode === 'accept' ? 'lawyerConsult.acceptPlaceholder' : 'lawyerConsult.rejectPlaceholder')} />
          <button type="submit" className="console-btn primary" disabled={send.isLoading}>{t(mode === 'accept' ? 'trip.confirm' : 'lawyerConsult.rejectConfirm')}</button>
          <button type="button" className="thread-action" onClick={() => setMode(null)}>{t('common.cancel')}</button>
        </form>
      ) : (
        <div className="ask-do">
          <button type="button" className="console-btn primary" onClick={() => open('accept')}>{t('lawyerPanel.accept')}</button>
          <button type="button" className="thread-action" onClick={() => open('reject')}>{t('lawyerPanel.reject')}</button>
        </div>
      )}
    </li>
  );
};

const NewRequests = ({ items, greeting, onDone }) => {
  const { t } = useTranslation();
  if (!items.length) return null;
  return <section className="ask-list"><h2>{t('trip.newAsks', { n: items.length })}</h2><ul>{items.map((r) => <Request key={r.id} item={r} greeting={greeting} onDone={onDone} />)}</ul></section>;
};

export default NewRequests;
