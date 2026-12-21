import React, { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import ErrorState from '../../components/UI/ErrorState';
import matterService from '../../services/matterService';
import DayStrip from '../../components/Matters/DayStrip';
import { matterFormat } from '../../components/Matters/matterUi';
import { useTranslation } from '../../i18n';
import { nearDate } from '../../utils/nearDate';

const daysTo = (date) => Math.ceil((new Date(date).getTime() - Date.now()) / 864e5);
const row = { textDecoration: 'none', color: 'var(--text)' };
const stamp = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const thisMonth = () => stamp(new Date());
const head = { margin: '0 0 8px', fontSize: 17, fontWeight: 500, color: 'var(--text)' };

/** Отчёт по клиенту: перед звонком юрист за десять секунд видит, что горит, сколько отработано и сколько должны. */
const LawyerClientPage = () => {
  const { id } = useParams();
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const [data, setData] = useState(null);
  const [state, setState] = useState('loading');
  const me = useSelector((s) => s.auth.user);
  const [search] = useSearchParams();
  const asked = /^\d{4}-\d{2}$/.test(search.get('month') || '') ? search.get('month') : null; // из строки предпросмотра автоотчёта
  const [month, setMonth] = useState(asked); // null — всё время, иначе «ГГГГ-ММ»
  const [busy, setBusy] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => { setMonth(asked); setData(null); setState('loading'); }, [id, asked]);
  useEffect(() => {
    let stale = false;
    // Смена месяца не гасит страницу: прежние цифры стоят, пока не пришли новые
    matterService.clientReport(id, month).then((r) => { if (!stale) { setData(r); setState('ready'); } }).catch((err) => { if (!stale) setState(err.response?.status === 404 ? 'missing' : 'error'); });
    return () => { stale = true; };
  }, [id, month, attempt]);

  const shift = (step) => setMonth((m) => { const [y, mo] = (m || thisMonth()).split('-').map(Number); return stamp(new Date(y, mo - 1 + step, 1)); });
  const act = async (name, work) => {
    setBusy(name);
    try { await work(); } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setBusy(null); }
  };
  const toggleEntry = (e, off = !e.offReport, reason) => act(e.id, async () => {
    const saved = await matterService.reportEntry(e.matterId, e.id, off, reason);
    setData((d) => ({ ...d, period: { ...d.period, entries: d.period.entries.map((x) => (x.id === e.id ? { ...x, ...saved } : x)) } }));
  });
  const download = () => act('pdf', async () => {
    const url = URL.createObjectURL(await matterService.clientReportPdf(id, month));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${t(month ? 'clientReport.fileMonth' : 'clientReport.fileAll', { name: data.client.name, month: month ? f.month(`${month}-15`) : '' })}.pdf` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  const send = () => window.confirm(t('clientReport.sendConfirm', { name: data.client.name })) && act('send', async () => {
    const sent = await matterService.sendClientReport(id, month);
    toast.success(t(sent.chat ? 'clientReport.sent' : 'clientReport.sentNoChat'));
  });

  if (state !== 'ready') return <GlassShell active="/lawyer/clients" role="lawyer" title={t('clientReport.title')}>
    {state === 'error' ? <ErrorState onRetry={() => { setState('loading'); setAttempt((n) => n + 1); }} /> : <p className="console-empty" role="status">{t(state === 'loading' ? 'common.loading' : 'clientReport.missing')} {state !== 'loading' && <Link to="/lawyer/clients">{t('clientReport.back')}</Link>}</p>}
  </GlassShell>;

  const { totals, matters, invoices, deadlines, sheets, meetings, period } = data;
  const when = (n) => (n < 0 ? t('clientReport.late', { n: -n }) : n === 0 ? t('clientReport.today') : t('clientReport.inDays', { n }));
  // Первая строка — то, что требует действия сейчас; пусто — так и говорим
  const urgent = [
    deadlines[0] && { to: '/lawyer/deadlines', text: t('clientReport.nowDeadline', { title: deadlines[0].title, when: when(daysTo(deadlines[0].dueAt)) }), hot: daysTo(deadlines[0].dueAt) <= 3 },
    invoices[0] && { to: `/invoices/${invoices[invoices.length - 1].id}`, text: t(invoices[invoices.length - 1].status === 'disputed' ? 'clientReport.nowDisputed' : 'clientReport.nowInvoice', { sum: f.money(invoices[invoices.length - 1].amount), n: Math.max(0, -daysTo(invoices[invoices.length - 1].createdAt)) }), hot: invoices[invoices.length - 1].status === 'disputed' },
    sheets[0] && { to: '/lawyer/templates', text: t(daysTo(sheets[0].createdAt) < 0 ? 'clientReport.nowSheet' : 'clientReport.nowSheetToday', { title: sheets[0].title, n: -daysTo(sheets[0].createdAt) }) },
    meetings.next && { to: '/lawyer/schedule', text: t('clientReport.nowMeeting', { date: f.day(meetings.next) }) },
  ].filter(Boolean);

  return <GlassShell active="/lawyer/clients" role="lawyer" title={data.client.name} subtitle={t('clientReport.subtitle', { n: meetings.done })}>
    <div className="print-sheet" style={{ maxWidth: 1000, margin: '0 auto', color: 'var(--text)' }}>
      {/* На бумаге и в PDF шапки кабинета нет: отчёт сам называет, о ком он, от кого и на какой день */}
      <div className="print-only">
        <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('clientReport.printTitle', { name: data.client.name })}</h1>
        <p style={{ margin: '4px 0 20px', fontSize: 13 }}>{t('clientReport.printMeta', { lawyer: me?.name || '', date: f.fullDay(new Date()) })}</p>
      </div>
      <div className="no-print" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
        <Link to="/lawyer/clients" className="console-btn" style={{ textDecoration: 'none' }}>{t('clientReport.back')}</Link>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="console-btn" onClick={() => window.print()} title={t('clientReport.printHint')}>{t('clientReport.print')}</button>
          <button type="button" className="console-btn" disabled={busy === 'pdf'} onClick={download}>{t('clientReport.pdf')}</button>
          <button type="button" className="console-btn primary" disabled={busy === 'send'} onClick={send}>{t('clientReport.send')}</button>
        </span>
      </div>
      {period && <p className="console-foot" style={{ textAlign: 'right', color: period.sentAt ? 'var(--accent)' : undefined }}>{period.sentAt ? t('clientReport.sentAt', { when: nearDate(period.sentAt, language) }) : t('clientReport.notSent')}</p>}
      <div className="no-print" role="tablist" aria-label={t('clientReport.periodLabel')} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 16 }}>
        <button type="button" className="console-tab" role="tab" aria-selected={!month} onClick={() => setMonth(null)}>{t('clientReport.allTime')}</button>
        <button type="button" className="console-tab" role="tab" aria-selected={Boolean(month)} onClick={() => setMonth(month || thisMonth())}>{f.month(`${month || thisMonth()}-15`)}</button>
        {month && <>
          <button type="button" className="console-btn" style={{ padding: '0 14px' }} onClick={() => shift(-1)} aria-label={t('clientReport.prevMonth')}>‹</button>
          <button type="button" className="console-btn" style={{ padding: '0 14px' }} onClick={() => shift(1)} disabled={month >= thisMonth()} aria-label={t('clientReport.nextMonth')}>›</button>
        </>}
      </div>
      <div style={{ paddingBottom: 24 }}>
        {urgent.length ? urgent.map((item) => <Link key={item.to + item.text} to={item.to} className="console-scale" style={row}>
          <span style={item.hot ? { color: 'var(--warning)' } : undefined}>{item.text}</span><b aria-hidden="true">→</b>
        </Link>) : <p className="console-empty" style={{ marginTop: 0 }}>{t('clientReport.calm')}</p>}
      </div>

      {period && <section className="console-section" style={{ marginBottom: 24 }}>
        <h2 style={head}>{t('clientReport.done', { month: f.month(`${period.month}-15`) })}</h2>
        <dl className="console-figures">
          <div><dt>{t('clientReport.worked')}</dt><dd className={period.minutes ? 'lead' : undefined}>{f.time(period.minutes)}</dd></div>
          <div><dt>{t('clientReport.periodAmount')}</dt><dd>{f.number(period.amount)}</dd></div>
          <div><dt>{t('clientReport.periodIssued')}</dt><dd>{f.number(period.issued)}</dd></div>
          <div><dt>{t('clientReport.paid')}</dt><dd>{f.number(period.paid)}</dd></div>
        </dl>
        <DayStrip entries={period.entries.filter((e) => !e.offReport)} format={f} />
        {period.entries.length ? period.entries.map((e) => <div key={e.id} className="console-scale" style={{ ...row, display: 'flex', flexWrap: 'wrap', alignItems: 'center', opacity: e.offReport ? 0.6 : 1 }}>
          <span style={{ flex: '1 1 240px' }}><span style={e.offReport ? { textDecoration: 'line-through' } : undefined}>{e.call ? t('matters.callNote') : e.note || t('clientReport.work')}</span><span style={{ color: 'var(--text2)' }}> · {f.day(e.date)} · {e.matterTitle}{e.offReport && ` · ${t('clientReport.offMark')}`}{e.paidApart && ` · ${t('matters.paidApart')}`}</span></span>
          {e.offReport && <select className="no-print" aria-label={t('clientReport.offWhy')} value={e.offReason || ''} disabled={busy === e.id} onChange={(ev) => toggleEntry(e, true, ev.target.value)}
            style={{ minHeight: 40, maxWidth: 190, padding: '0 8px', border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', font: 'inherit', fontSize: 13 }}>
            <option value="">{t('clientReport.offWhy')}</option>{['internal', 'gift', 'other'].map((r) => <option key={r} value={r}>{t(`clientReport.off_${r}`)}</option>)}
          </select>}
          <b>{f.time(e.minutes)}</b>
          <button type="button" className="no-print" disabled={busy === e.id} aria-pressed={e.offReport} title={t('clientReport.offHint')} onClick={() => toggleEntry(e)}
            style={{ minHeight: 44, padding: '0 8px', border: 0, background: 'none', font: 'inherit', fontSize: 13, color: 'var(--accent)', cursor: 'pointer', whiteSpace: 'nowrap' }}>{t(e.offReport ? 'clientReport.offUndo' : 'clientReport.offDo')}</button>
        </div>) : <p className="console-empty">{t('clientReport.doneEmpty')}</p>}
        {period.entries.some((e) => e.offReport) && <p className="console-foot">{t('clientReport.offNote')}</p>}
        {period.meetings > 0 && <p className="console-foot">{t('clientReport.meetingsIn', { n: period.meetings })}</p>}
        {(period.plan.deadlines.length > 0 || period.plan.meetings.length > 0) && <>
          <h2 style={{ ...head, marginTop: 24 }}>{t('clientReport.plan', { month: f.month(`${period.plan.month}-15`) })}</h2>
          {period.plan.deadlines.map((d) => <div key={d.id} className="console-scale" style={row}><span>{d.title}<span style={{ color: 'var(--text2)' }}> · {d.matterTitle}</span></span><b>{f.day(d.dueAt)}</b></div>)}
          {period.plan.meetings.map((at, i) => <div key={at} className="console-scale" style={row}><span>{t('clientReport.planMeeting')}{period.plan.cant?.includes(period.plan.meetingIds?.[i]) && <span style={{ color: 'var(--warning)' }}> · {t('clientReport.planCant')}</span>}</span><b>{f.day(at)}</b></div>)}
          <p className="console-foot">{period.plan.seenAt ? t('clientReport.planSeen', { date: f.fullDay(period.plan.seenAt) }) : t('clientReport.planNotSeen')}</p>
        </>}
        <h2 style={{ ...head, marginTop: 24 }}>{t('clientReport.allTime')}</h2>
      </section>}

      <dl className="console-figures">
        <div><dt>{t('clientReport.worked')}</dt><dd>{f.time(totals.minutes)}</dd></div>
        <div><dt>{t('clientReport.unbilled')}</dt><dd className={totals.unbilled ? 'lead' : undefined}>{f.number(totals.unbilled)}<small>{t('clientReport.unbilledHint')}</small></dd></div>
        <div><dt>{t('clientReport.owed')}</dt><dd>{f.number(totals.owed)}</dd></div>
        <div><dt>{t('clientReport.paid')}</dt><dd>{f.number(totals.paid)}</dd></div>
      </dl>

      <section className="console-section" style={{ marginTop: 24 }}>
        <h2 style={head}>{t('clientReport.matters')}</h2>
        {matters.length ? matters.map((m) => <Link key={m.id} to="/lawyer/matters" className="console-row" style={{ ...row, paddingBottom: 14 }}>
          <span className="console-row-top">
            <span className="console-row-main"><b>{m.title}</b><span>{[t(`matters.status_${m.status}`), m.stage && t(`stages.${m.stage}`), m.outcome && t(`matters.outcome_${m.outcome}`)].filter(Boolean).join(' · ')}</span></span>
            <span className="console-row-hours">{t('clientReport.hoursOf', { spent: f.time(m.minutes), cap: m.hoursTo })}</span>
          </span>
          <span className="console-meter"><i className={m.minutes >= m.hoursTo * 48 ? 'hot' : undefined} style={{ width: `${Math.min(100, (m.minutes / (m.hoursTo * 60)) * 100)}%` }} /></span>
        </Link>) : <p className="console-empty">{t('clientReport.noMatters')}</p>}
      </section>

      {!!invoices.length && <section className="console-section">
        <h2 style={head}>{t('clientReport.invoices')}</h2>
        {invoices.map((i) => <Link key={i.id} to={`/invoices/${i.id}`} className="console-scale" style={row}>
          <span>{t('clientReport.invoiceRow', { id: i.id, title: i.matterTitle, date: f.day(i.createdAt) })}{i.status === 'disputed' && <span style={{ color: 'var(--error)' }}> · {t('clientReport.disputed')}</span>}</span><b>{f.money(i.amount)}</b>
        </Link>)}
      </section>}

      {!!deadlines.length && <section className="console-section">
        <h2 style={head}>{t('clientReport.deadlines')}</h2>
        {deadlines.map((d) => <Link key={d.id} to="/lawyer/deadlines" className="console-scale" style={row}>
          <span>{d.title}<span style={{ color: 'var(--text2)' }}> · {d.matterTitle}</span></span><b style={daysTo(d.dueAt) <= 3 ? { color: 'var(--warning)' } : undefined}>{f.day(d.dueAt)}, {when(daysTo(d.dueAt))}</b>
        </Link>)}
      </section>}

      {!!sheets.length && <section className="console-section">
        <h2 style={head}>{t('clientReport.sheets')}</h2>
        {sheets.map((s) => <Link key={s.id} to="/lawyer/templates" className="console-scale" style={row}>
          <span>{s.title}</span><b>{daysTo(s.createdAt) < 0 ? t('clientReport.waits', { n: -daysTo(s.createdAt) }) : t('clientReport.sentToday')}</b>
        </Link>)}
      </section>}

      <p className="console-foot">{matters.some((m) => m.status === 'active' && !m.caseShared) && `${t('clientReport.notShared')} `}{meetings.last && t('clientReport.lastMeeting', { date: f.fullDay(meetings.last) })}</p>
    </div>
  </GlassShell>;
};

export default LawyerClientPage;
