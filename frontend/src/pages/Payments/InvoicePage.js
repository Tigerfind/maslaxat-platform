import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { toast } from 'react-toastify';
import { SkeletonLine } from '../../components/UI/Skeleton';
import { ghostBtn, goldBtn } from '../../components/Client/caseUi';
import { INVOICE_COLOR, errorText, field, linkBtn, matterFormat, text2 } from '../../components/Matters/matterUi';
import matterService from '../../services/matterService';
import { useTranslation } from '../../i18n';

const InvoicePage = () => {
  const { t, language } = useTranslation();
  const { invoiceId } = useParams();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const role = useSelector((s) => s.auth.role || s.auth.user?.role);
  const f = matterFormat(t, language);
  const [reason, setReason] = useState(null); // null — форма спора закрыта
  const key = ['invoice', invoiceId];
  // Из Payme человек возвращается во вкладку сам: перечитываем счёт, чтобы он увидел «Оплачен»
  const { data: i, error } = useQuery(key, () => matterService.getInvoice(invoiceId), { staleTime: 0, refetchOnWindowFocus: true, retry: 1 });
  const { mutate: act, isLoading: busy } = useMutation(({ action, body }) => matterService.invoiceAct(invoiceId, action, body), {
    onSuccess: (result) => {
      if (result.checkoutUrl) { window.location.assign(result.checkoutUrl); return; }
      setReason(null); cache.invalidateQueries(key); cache.invalidateQueries('matters');
    },
    onError: (err) => { toast.error(errorText(err, t)); cache.invalidateQueries(key); },
  });
  const client = role === 'client';
  const open = i && ['sent', 'disputed'].includes(i.status);
  const back = () => navigate(client ? (i?.caseId ? `/cases/${i.caseId}` : '/payments') : '/lawyer/matters');

  return (
    <main style={{ minHeight: '100dvh', background: 'var(--canvas)', padding: 'clamp(12px, 3vw, 32px)', boxSizing: 'border-box' }}>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
          <button type="button" onClick={back} style={linkBtn}>← {t('matters.back')}</button>
          {i && <button type="button" onClick={() => window.print()} style={linkBtn}>{t('matters.print')}</button>}
        </div>
        <article className="invoice-paper" style={{ padding: 'clamp(20px, 5vw, 48px)', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', boxShadow: 'var(--card-shadow)', color: 'var(--text)' }}>
          {!i && (error ? <p role="alert" style={text2}>{errorText(error, t)}</p> : <><SkeletonLine width="40%" height={24} /><SkeletonLine style={{ marginTop: 20 }} /></>)}
          {i && (
            <>
              <header style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', gap: '4px 20px' }}>
                <h1 style={{ margin: 0, fontSize: 26, fontWeight: 400 }}>{t('matters.invoiceNo', { n: i.id })}</h1>
                <strong style={{ fontSize: 14, fontWeight: 600, color: INVOICE_COLOR[i.status] }}>{t(`matters.invoice_${i.status}`)}{i.paidAt && `, ${f.fullDay(i.paidAt)}`}</strong>
              </header>
              <p style={text2}>{t('matters.invoiceFrom', { date: f.fullDay(i.createdAt) })}</p>
              <dl style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '6px 20px', margin: '24px 0 28px', fontSize: 15, lineHeight: 1.5 }}>
                {[['lawyer', i.lawyer?.name], ['client', i.client?.name], ['matter', i.title], ['rateLabel', f.money(i.rate)]].map(([k, v]) => (
                  <React.Fragment key={k}><dt style={{ color: 'var(--text2)' }}>{t(`matters.${k}`)}</dt><dd style={{ margin: 0, overflowWrap: 'anywhere' }}>{v}</dd></React.Fragment>
                ))}
              </dl>
              <table className="invoice-lines">
                <thead><tr><th>{t('matters.work')}</th><th>{t('matters.time')}</th><th>{t('matters.amount')}</th></tr></thead>
                <tbody>
                  {i.lines.map((l, n) => (
                    <tr key={n}>
                      <td>{l.note}<span style={{ display: 'block', fontSize: 12.5, color: 'var(--text2)' }}>{f.day(l.date)}{l.manual && ` · ${t('matters.manualMark')}`}</span></td>
                      <td>{f.time(l.minutes)}</td><td>{f.number(l.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12, margin: '20px 0 0', fontSize: 20, fontVariantNumeric: 'tabular-nums' }}>
                <span>{t('matters.total')}, {f.time(i.minutes)}</span><strong style={{ fontWeight: 600 }}>{f.money(i.amount)}</strong>
              </p>
              {i.status === 'disputed' && <p style={{ ...text2, marginTop: 20, color: 'var(--text)' }}><b style={{ color: 'var(--error)' }}>{t('matters.disputed')}</b> {i.disputeReason}</p>}
            </>
          )}
        </article>
        {open && (
          <div className="no-print" style={{ marginTop: 16 }}>
            {client && reason === null && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button type="button" disabled={busy} onClick={() => act({ action: 'pay' })} style={goldBtn}>{t('matters.pay', { sum: f.money(i.amount) })}</button>
                {i.status === 'sent' && <button type="button" onClick={() => setReason('')} style={ghostBtn}>{t('matters.disputeBtn')}</button>}
              </div>
            )}
            {reason !== null && (
              <form onSubmit={(e) => { e.preventDefault(); act({ action: 'dispute', body: { reason } }); }}>
                <label><span style={{ display: 'block', marginBottom: 6, fontSize: 14, color: 'var(--text)' }}>{t('matters.disputeLabel')}</span>
                  <textarea style={{ ...field, resize: 'vertical' }} rows={3} minLength={5} maxLength={1000} required autoFocus value={reason} onChange={(e) => setReason(e.target.value)} /></label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 10 }}>
                  <button type="submit" disabled={busy} style={goldBtn}>{t('matters.disputeSend')}</button>
                  <button type="button" onClick={() => setReason(null)} style={ghostBtn}>{t('common.cancel')}</button>
                </div>
              </form>
            )}
            {!client && <button type="button" disabled={busy} onClick={() => window.confirm(t('matters.cancelConfirm')) && act({ action: 'cancel' })} style={ghostBtn}>{t('matters.cancelInvoice')}</button>}
          </div>
        )}
      </div>
    </main>
  );
};

export default InvoicePage;
