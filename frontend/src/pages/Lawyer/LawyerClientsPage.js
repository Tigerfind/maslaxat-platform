import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import ErrorState from '../../components/UI/ErrorState';
import matterService from '../../services/matterService';
import { matterFormat } from '../../components/Matters/matterUi';
import { useTranslation } from '../../i18n';
import { nearDate } from '../../utils/nearDate';

const daysTo = (date) => Math.ceil((new Date(date).getTime() - Date.now()) / 864e5);

/** Все клиенты юриста строками: у каждого сразу видно, что горит; спокойные — ниже. */
const LawyerClientsPage = () => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const [rows, setRows] = useState(null);
  const [failed, setFailed] = useState(null);
  const [query, setQuery] = useState('');
  const load = () => { setFailed(null); matterService.clientsOverview().then((r) => setRows(Array.isArray(r) ? r : [])).catch(setFailed); };
  useEffect(load, []);
  const [busy, setBusy] = useState(null);
  const [auto, setAuto] = useState(null);
  useEffect(() => { matterService.autoPreview().then(setAuto).catch(() => {}); }, []);
  const remind = async (c) => {
    setBusy(c.id);
    try {
      await matterService.remindPayment(c.id);
      setRows((list) => list.map((x) => (x.id === c.id ? { ...x, payReminded: true } : x)));
      toast.success(t('clientReport.remindPayDone', { name: c.name }));
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setBusy(null); }
  };
  const shown = useMemo(() => (rows || []).filter((c) => (c.name || '').toLowerCase().includes(query.trim().toLowerCase())), [rows, query]);

  const hot = (c) => {
    const n = c.deadline && daysTo(c.deadline.dueAt);
    return [
      c.disputed && { text: t('clientReport.listDisputed'), warn: true },
      c.deadline && { text: t('clientReport.nowDeadline', { title: c.deadline.title, when: n < 0 ? t('clientReport.late', { n: -n }) : n === 0 ? t('clientReport.today') : t('clientReport.inDays', { n }) }), warn: n <= 3 },
      c.owed > 0 && !c.disputed && { text: t('clientReport.listOwed', { sum: f.money(c.owed) }) },
      c.sheets > 0 && { text: t('clientReport.listSheets', { n: c.sheets }) },
      c.unbilled > 0 && { text: t('clientReport.listUnbilled', { sum: f.money(c.unbilled) }) },
    ].filter(Boolean);
  };

  return <GlassShell active="/lawyer/clients" role="lawyer" title={t('nav.clients')} subtitle={t('clientReport.listSubtitle')}>
    <div style={{ maxWidth: 1000, margin: '0 auto', color: 'var(--text)' }}>
      {failed ? <ErrorState error={failed} onRetry={load} />
        : !rows ? <p className="console-empty" role="status">{t('common.loading')}</p>
        : !rows.length ? <p className="console-empty">{t('clientReport.listEmpty')} <Link to="/lawyer/consultations">{t('nav.consultations')}</Link></p>
        : <>
          {/* Что уйдёт клиентам первого числа: видно заранее, пока записи ещё можно поправить */}
          {auto?.on && auto.clients.length > 0 && <p style={{ margin: '0 0 16px', fontSize: 14, lineHeight: 1.6, color: 'var(--text2)' }}>
            {t('clientReport.autoLine', { date: f.fullDay(auto.sendAt), month: f.month(`${auto.month}-15`) })}{' '}
            {auto.clients.map((c, i) => <React.Fragment key={c.id}>{i > 0 && ', '}<Link to={`/lawyer/clients/${c.id}?month=${auto.month}`} style={{ color: 'var(--accent)' }}>{c.name}</Link> ({f.time(c.minutes)})</React.Fragment>)}.{' '}
            <Link to="/lawyer/profile/edit" style={{ color: 'var(--text2)' }}>{t('clientReport.autoOff')}</Link>
          </p>}
          {rows.length > 6 && <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('clientReport.listFind')} aria-label={t('clientReport.listFind')}
            style={{ width: '100%', maxWidth: 360, boxSizing: 'border-box', minHeight: 44, marginBottom: 16, padding: '0 14px', font: 'inherit', fontSize: 16, color: 'var(--text)', background: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)' }} />}
          {shown.map((c) => {
            const items = hot(c);
            return <div key={c.id} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, borderTop: '1px solid var(--border)' }}>
            <Link to={`/lawyer/clients/${c.id}?month=${new Date().toISOString().slice(0, 7)}`} className="console-btn" style={{ order: 2, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>{t('clientReport.listReport')}</Link>
            <span style={{ order: 3, flexBasis: '100%', margin: '-6px 0 10px', textAlign: 'right', fontSize: 12.5, color: c.reportSentAt ? 'var(--text2)' : 'var(--text3)' }}>{c.reportSentAt ? t('clientReport.listSent', { when: nearDate(c.reportSentAt, language) }) : t('clientReport.listNotSent')}</span>
            <Link to={`/lawyer/clients/${c.id}`} className="console-row" style={{ flex: '1 1 260px', textDecoration: 'none', color: 'var(--text)', paddingBottom: 14, borderRadius: 0 }}>
              <span className="console-row-top">
                <span className="console-row-main"><b>{c.name}</b>
                  <span>{items.length
                    ? items.map((item, i) => <React.Fragment key={item.text}>{i > 0 && ' · '}<span style={item.warn ? { color: 'var(--warning)' } : undefined}>{item.text}</span></React.Fragment>)
                    : t('clientReport.listCalm', { date: f.day(c.lastAt) })}</span>
                </span>
                <span className="console-row-hours" style={{ color: 'var(--text2)' }}>{c.active ? t('clientReport.listActive', { n: c.active }) : t('clientReport.listNoActive')}</span>
              </span>
            </Link>
            {/* Кнопка стоит рядом со строкой, а не внутри ссылки; спорный счёт не напоминаем */}
            {c.waiting > 0 && (c.payReminded
              ? <span style={{ fontSize: 13, color: 'var(--text2)', paddingBottom: 12 }}>{t('clientReport.remindedToday')}</span>
              : <button type="button" className="console-btn" style={{ marginBottom: 12 }} disabled={busy === c.id} onClick={() => remind(c)}>{t('clientReport.remindPay')}</button>)}
            </div>;
          })}
          {!shown.length && <p className="console-empty">{t('clientReport.listNone')}</p>}
        </>}
    </div>
  </GlassShell>;
};

export default LawyerClientsPage;
