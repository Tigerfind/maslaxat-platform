import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import ConfirmDialog from '../../components/UI/ConfirmDialog';
import EmptyState from '../../components/UI/EmptyState';
import ErrorState from '../../components/UI/ErrorState';
import { SkeletonLine } from '../../components/UI/Skeleton';
import { transcriptApi } from '../../components/Call/callRecord';
import matterService from '../../services/matterService';
import { useTranslation } from '../../i18n';
import { useBack } from '../../utils/useBack';

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** Расшифровка разговора. Видят только двое, удалить может любой из них. */
const TranscriptPage = () => {
  const { consultationId: id } = useParams();
  const { t } = useTranslation();
  const cache = useQueryClient();
  const role = useSelector((state) => state.auth.role);
  const back = useBack(role === 'lawyer' ? '/lawyer/consultations' : `/consultations/${id}`);
  const [removing, setRemoving] = useState(false);
  const [find, setFind] = useState('');
  const [cur, setCur] = useState(-1);
  const navigate = useNavigate();
  const key = ['transcript', id];
  const { data, isError, error, refetch } = useQuery(key, () => transcriptApi.get(id), { retry: false, refetchInterval: (d) => (['recording', 'processing'].includes(d?.status) ? 4000 : false) });

  const fail = (err) => toast.error(err.response?.data?.error || t('common.error'));
  const again = useMutation(() => transcriptApi.act(id, 'retry'), { onSuccess: () => cache.invalidateQueries(key), onError: fail });
  const remove = useMutation(() => transcriptApi.remove(id), { onSuccess: () => { setRemoving(false); cache.invalidateQueries(key); }, onError: fail });
  const minutes = data?.stoppedAt ? Math.max(1, Math.round((new Date(data.stoppedAt) - new Date(data.startedAt)) / 60000)) : 0;
  const bill = useMutation(() => matterService.act(data.billTo.id, 'entries', { startedAt: data.startedAt, minutes, note: t('record.entryNote') }), { onSuccess: () => { toast.success(t('record.billed')); cache.invalidateQueries(key); }, onError: fail });

  const nameOf = (who) => (who === data.myRole ? t('record.me') : data.other || t(`record.${who}`));
  const copy = () => navigator.clipboard.writeText(data.segments.map((s) => `${clock(s.at)} ${nameOf(s.role)}: ${s.text}`).join('\n'))
    .then(() => toast.success(t('record.copied')), () => toast.error(t('common.error')));
  const waiting = ['recording', 'processing'].includes(data?.status);
  const lines = () => data.segments.map((s) => `${clock(s.at)} ${nameOf(s.role)}: ${s.text}`).join('\n');
  // shortcut: в elɘx уходит до 6000 знаков разговора — хватает на ~20 минут; длиннее — нужен серверный пересказ
  const askElex = (key) => navigate('/ai-chat', { state: { autoSend: `${t(`record.${key}Prompt`)}\n\n${lines().slice(0, 6000)}`, fresh: true } });
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lines()], { type: 'text/plain;charset=utf-8' }));
    a.download = `${t('record.title')} ${new Date(data.startedAt).toISOString().slice(0, 10)}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const q = find.trim().toLowerCase();
  const hits = q && data?.segments ? data.segments.filter((s) => s.text.toLowerCase().includes(q)).length : 0;
  // Enter — к следующему совпадению, Shift+Enter — к предыдущему; текущее подсвечено ярче
  const go = (step) => {
    const all = [...document.querySelectorAll('.talk p mark')];
    if (!all.length) return;
    const i = (cur + step + all.length) % all.length;
    all.forEach((m, j) => m.toggleAttribute('data-cur', j === i));
    all[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
    setCur(i);
  };
  const mark = (text) => {
    if (!q) return text;
    const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'i'));
    return parts.map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x));
  };

  return (
    <GlassShell active={role === 'lawyer' ? '/lawyer/consultations' : '/consultations'} title={t('record.title')} subtitle={data?.other || ''} role={role}>
      <p style={{ margin: '0 0 16px' }}><button type="button" className="chain-link" onClick={back}>← {t('record.back')}</button></p>
      {isError && ([403, 404].includes(error?.response?.status) ? <EmptyState title={t('record.gone')} /> : <ErrorState error={error} onRetry={refetch} />)}
      {!data && !isError && <><SkeletonLine width="60%" height={18} /><SkeletonLine style={{ marginTop: 16 }} /></>}
      {data && waiting && <div role="status" className="talk-wait"><i aria-hidden="true" /><p>{t(`record.wait_${data.status}`)}</p></div>}
      {data?.status === 'failed' && <div role="alert"><p>{data.error}</p><button type="button" className="chain-link" disabled={again.isLoading} onClick={() => again.mutate()}>{t('record.retry')}</button></div>}
      {data && !waiting && !['failed', 'ready'].includes(data.status) && <EmptyState title={t('record.none')} />}
      {data?.status === 'ready' && (
        <>
          <p className="chain-note">{t('record.private')}</p>
          {/* что делать с разговором дальше: итоги и шаги от elɘx, документ по договорённостям, поиск по тексту */}
          <div className="talk-next">
            {role === 'client' && (
              <>
                <button type="button" className="console-btn primary" onClick={() => askElex('sum')}>{t('record.sum')}</button>
                <button type="button" className="thread-action" onClick={() => askElex('doc')}>{t('record.doc')}</button>
              </>
            )}
            <label className="talk-find">
              <input type="search" value={find} onChange={(e) => { setFind(e.target.value); setCur(-1); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey ? -1 : 1); } }} placeholder={t('record.find')} aria-label={t('record.find')} />
              {q && <span aria-live="polite">{t('record.hits', { n: hits })}</span>}
              {q && hits > 0 && <><button type="button" className="talk-step" aria-label={t('record.prev')} onClick={() => go(-1)}>↑</button><button type="button" className="talk-step" aria-label={t('record.next')} onClick={() => go(1)}>↓</button></>}
            </label>
          </div>
          <ol className="talk">
            {data.segments.map((s, i) => (
              <li key={`${s.at}-${i}`} data-role={s.role}>
                {/* имя только там, где заговорил другой */}
                {data.segments[i - 1]?.role !== s.role && <b>{nameOf(s.role)}</b>}
                <time>{clock(s.at)}</time>
                <p>{mark(s.text)}</p>
              </li>
            ))}
          </ol>
        </>
      )}
      {['ready', 'failed'].includes(data?.status) && (
        <div className="ask-do">
          {data.billTo && <button type="button" className="console-btn primary" disabled={bill.isLoading} onClick={() => bill.mutate()}>{t('record.bill', { n: minutes, title: data.billTo.title })}</button>}
          {data.status === 'ready' && <button type="button" className="thread-action" onClick={copy}>{t('record.copy')}</button>}
          {data.status === 'ready' && <button type="button" className="thread-action" onClick={download}>{t('record.download')}</button>}
          <button type="button" className="thread-action" onClick={() => setRemoving(true)}>{t('record.remove')}</button>
        </div>
      )}
      <ConfirmDialog open={removing} danger title={t('record.removeTitle')} message={t('record.removeText')} confirmLabel={t('record.remove')} busy={remove.isLoading} onConfirm={() => remove.mutate()} onClose={() => setRemoving(false)} />
    </GlassShell>
  );
};

export default TranscriptPage;
