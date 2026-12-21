import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from 'react-query';
import { StopRounded, PlayArrowRounded } from '../UI/iconSet';
import { toast } from 'react-toastify';
import matterService from '../../services/matterService';
import { tellNews } from '../../utils/news';
import { useTranslation } from '../../i18n';
import { daysAway } from '../../utils/nearDate';
import { card, ghostBtn, goldBtn } from '../Client/caseUi';
import DayStrip from './DayStrip';
import HoursScale from './HoursScale';
import StageLine from './StageLine';
import { INVOICE_COLOR, errorText, field, linkBtn, matterFormat, text2 } from './matterUi';

const row = { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 };
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

/** Часы, прошедшие на таймере: 0:07:31. Паузы не считаются; на паузе часы стоят. */
export const useElapsed = (running) => {
  const { startedAt, pausedAt, pausedSeconds = 0 } = running || {};
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!startedAt) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  const seconds = startedAt ? Math.max(0, Math.floor(((pausedAt ? new Date(pausedAt) : now) - new Date(startedAt)) / 1000) - pausedSeconds) : 0;
  const pad = (n) => String(n).padStart(2, '0');
  return { minutes: Math.max(1, Math.ceil(seconds / 60)), clock: `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}` };
};

const Label = ({ text, children, width = 'auto' }) => (
  <label style={{ display: 'block', flex: width === 'auto' ? '1 1 220px' : `0 0 ${width}`, minWidth: 0 }}>
    <span style={{ display: 'block', marginBottom: 6, fontSize: 13, color: 'var(--text2)' }}>{text}</span>{children}
  </label>
);

// Одна форма на два случая: остановить таймер и внести время вручную
const WorkForm = ({ timer, minutes, busy, onSave, onCancel }) => {
  const { t } = useTranslation();
  const [form, setForm] = useState({ minutes, note: '', day: today() });
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const submit = (e) => {
    e.preventDefault();
    const body = { minutes: Number(form.minutes), note: form.note };
    onSave(timer ? body : { ...body, startedAt: form.day === today() ? new Date().toISOString() : `${form.day}T12:00:00` });
  };
  return (
    <form onSubmit={submit} style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
      <div style={{ ...row, alignItems: 'flex-end' }}>
        <Label text={t('matters.whatDone')}><input style={field} value={form.note} onChange={set('note')} maxLength={500} required placeholder={t('matters.whatDoneHint')} autoFocus /></Label>
        <Label text={t('matters.minutes')} width="110px"><input style={field} type="number" inputMode="numeric" min={1} max={timer ? minutes : 720} value={form.minutes} onChange={set('minutes')} required /></Label>
        {!timer && <Label text={t('matters.day')} width="160px"><input style={field} type="date" max={today()} value={form.day} onChange={set('day')} required /></Label>}
      </div>
      {timer && <p style={{ ...text2, marginTop: 8, fontSize: 13 }}>{t('matters.stopHint')}</p>}
      <div style={{ ...row, marginTop: 12 }}>
        <button type="submit" disabled={busy} style={goldBtn}>{t('matters.save')}</button>
        <button type="button" onClick={onCancel} style={ghostBtn}>{t('common.cancel')}</button>
      </div>
    </form>
  );
};

const LimitForm = ({ matter, busy, onSave, onCancel }) => {
  const { t } = useTranslation();
  const [hoursTo, setHoursTo] = useState(matter.hoursTo + 2);
  const [reason, setReason] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave({ hoursTo: Number(hoursTo), reason }); }} style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid var(--border)' }}>
      <div style={{ ...row, alignItems: 'flex-end' }}>
        <Label text={t('matters.newCap')} width="130px"><input style={field} type="number" min={matter.hoursTo + 1} max={200} value={hoursTo} onChange={(e) => setHoursTo(e.target.value)} required /></Label>
        <Label text={t('matters.whyMore')}><input style={field} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} required placeholder={t('matters.whyMoreHint')} /></Label>
      </div>
      <div style={{ ...row, marginTop: 12 }}>
        <button type="submit" disabled={busy} style={goldBtn}>{t('matters.askLimit')}</button>
        <button type="button" onClick={onCancel} style={ghostBtn}>{t('common.cancel')}</button>
      </div>
    </form>
  );
};

export const OUTCOMES = ['won', 'partly', 'settled', 'lost', 'stopped'];

const OutcomeForm = ({ matter, busy, onSave, onCancel }) => {
  const { t } = useTranslation();
  const [outcome, setOutcome] = useState(matter.outcome || '');
  const [note, setNote] = useState(matter.outcomeNote || '');
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave({ outcome, note }); }} style={{ marginTop: 14 }}>
      <div style={{ ...row, alignItems: 'flex-end' }}>
        <Label text={t('matters.outcomePick')} width="230px">
          <select style={field} value={outcome} onChange={(e) => setOutcome(e.target.value)} required>
            <option value="" disabled>{t('matters.outcomeNotSet')}</option>
            {OUTCOMES.map((o) => <option key={o} value={o}>{t(`matters.outcome_${o}`)}</option>)}
          </select>
        </Label>
        <Label text={t('matters.outcomeNote')}><input style={field} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder={t('matters.outcomeNoteHint')} /></Label>
      </div>
      <p style={{ ...text2, marginTop: 8, fontSize: 13 }}>{t('matters.outcomeAsk')}</p>
      <div style={{ ...row, marginTop: 12 }}>
        <button type="submit" disabled={busy} style={goldBtn}>{t('matters.outcomeSave')}</button>
        {onCancel && <button type="button" onClick={onCancel} style={ghostBtn}>{t('common.cancel')}</button>}
      </div>
    </form>
  );
};

/** Дело по часам. Обе стороны видят одни и те же цифры, отличаются только кнопки. */
// fold — строка пульта у юриста: шапка видна всегда, остальное раскрывается (закрытые дела свёрнуты)
const MatterCard = ({ matter: m, role, fold, share }) => {
  const Wrap = fold ? 'details' : 'article', Head = fold ? 'summary' : 'div';
  const { t, language } = useTranslation();
  const cache = useQueryClient();
  const f = matterFormat(t, language);
  const [form, setForm] = useState(null); // stop | manual | limit | outcome
  const lawyer = role === 'lawyer';
  const { clock, minutes: ticking } = useElapsed(m.running);
  const { mutate: act, isLoading: busy } = useMutation(({ action, body, entryId }) => (entryId ? matterService.removeEntry(m.id, entryId) : matterService.act(m.id, action, body)), {
    onSuccess: () => { setForm(null); tellNews(); cache.invalidateQueries('matters'); cache.invalidateQueries('cost-forecast'); },
    onError: (err) => { toast.error(errorText(err, t)); cache.invalidateQueries('matters'); },
  });
  const spent = m.minutes + (m.running ? ticking : 0);
  const sumOf = (minutes) => f.money(Math.round((minutes * m.rate) / 60));
  const other = lawyer ? m.client : m.lawyer;
  const money = t('matters.sumRange', { range: f.range(f.number(m.hoursFrom * m.rate), f.number(m.hoursTo * m.rate)) });
  const finish = () => window.confirm(t(lawyer ? 'matters.finishConfirm' : 'matters.finishConfirmClient')) && act({ action: 'close' });

  return (
    <Wrap {...(fold ? { id: `m-${m.id}`, className: 'console-fold padded', open: m.status !== 'closed' } : { style: { ...card, padding: 'clamp(18px, 3vw, 26px)', marginBottom: 16 } })}>
      <Head>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: '4px 16px' }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 500, lineHeight: 1.4, color: 'var(--text)', overflowWrap: 'anywhere' }}>{m.title}</h2>
        <span style={{ fontSize: 13, lineHeight: 1.9, color: m.status === 'active' ? 'var(--success)' : 'var(--text2)' }}>{t(`matters.status_${m.status}`)}</span>
      </div>
      {/* юристу имя клиента ведёт в отчёт по нему: всё о человеке одной страницей */}
      <p style={text2}>{lawyer && other?.id ? <Link to={`/lawyer/clients/${other.id}`} onClick={(event) => event.stopPropagation()} style={{ color: 'var(--accent-dark)', textUnderlineOffset: 3 }}>{other.name}</Link> : other?.name} · {t('matters.perHour', { sum: f.number(m.rate) })}</p>
      </Head>

      {m.status === 'offered' && (
        <>
          {m.scope && <p style={{ ...text2, marginTop: 12, whiteSpace: 'pre-wrap', color: 'var(--text)' }}>{m.scope}</p>}
          <p style={{ margin: '14px 0 0', fontSize: 20, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{money}</p>
          <p style={text2}>{t('matters.hoursRange', { range: f.range(m.hoursFrom, m.hoursTo) })}. {t(lawyer ? 'matters.offerWait' : 'matters.offerPromise', { n: m.hoursTo })}</p>
          <div style={{ ...row, marginTop: 16 }}>
            {lawyer
              ? <button type="button" disabled={busy} onClick={() => act({ action: 'close' })} style={ghostBtn}>{t('matters.withdraw')}</button>
              : <>
                <button type="button" disabled={busy} onClick={() => act({ action: 'accept' })} style={goldBtn}>{t('matters.accept')}</button>
                <button type="button" disabled={busy} onClick={() => act({ action: 'decline' })} style={ghostBtn}>{t('matters.decline')}</button>
              </>}
          </div>
        </>
      )}

      {['active', 'closed'].includes(m.status) && (
        <>
          <StageLine stage={m.stage} stageAt={m.stageAt} busy={busy} onChange={lawyer && m.status === 'active' ? (stage) => act({ action: 'stage', body: { stage } }) : undefined} />
          {m.status === 'closed' && m.outcome && form !== 'outcome' && (
            <p style={{ ...text2, marginTop: 14, color: 'var(--text)' }}>
              {t('matters.outcomeTitle')}: <span style={{ fontWeight: 500 }}>{t(`matters.outcome_${m.outcome}`)}</span>
              {lawyer && <button type="button" onClick={() => setForm('outcome')} style={{ ...linkBtn, marginLeft: 12, fontSize: 13 }}>{t('matters.outcomeEdit')}</button>}
              {m.outcomeNote && <span style={{ display: 'block', color: 'var(--text2)', overflowWrap: 'anywhere' }}>{m.outcomeNote}</span>}
              {m.outcomeAnswer && <span style={{ display: 'block', fontSize: 13, color: m.outcomeAnswer === 'confirmed' ? 'var(--success)' : 'var(--warning)' }}>{t(`matters.outcome_${m.outcomeAnswer}_${role}`)}</span>}
            </p>
          )}
          {m.status === 'closed' && m.outcome && !m.outcomeAnswer && !lawyer && (
            <div style={{ ...row, marginTop: 10 }}>
              <span style={{ ...text2, flex: '1 1 100%', fontSize: 13 }}>{t('matters.outcomeConfirmAsk')}</span>
              <button type="button" disabled={busy} onClick={() => act({ action: 'outcome/answer', body: { agree: true } })} style={goldBtn}>{t('matters.outcomeAgree')}</button>
              <button type="button" disabled={busy} onClick={() => act({ action: 'outcome/answer', body: { agree: false } })} style={ghostBtn}>{t('matters.outcomeDisagree')}</button>
            </div>
          )}
          {m.status === 'closed' && m.acceptedAt && lawyer && (form === 'outcome' || (!m.outcome && !form)) && (
            <OutcomeForm matter={m} busy={busy} onSave={(body) => act({ action: 'outcome', body })} onCancel={m.outcome ? () => setForm(null) : undefined} />
          )}
          <p style={{ margin: '14px 0 0', fontSize: 20, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' }}>{f.time(spent)} · {sumOf(spent - (m.paidMinutes || 0))}</p>
          <HoursScale minutes={spent} hoursFrom={m.hoursFrom} hoursTo={m.hoursTo} />

          {m.requestedHoursTo && (
            <div role={lawyer ? undefined : 'alert'} style={{ marginTop: 14, padding: '14px 16px', border: '1px solid var(--warning)', borderRadius: 'var(--radius)' }}>
              <p style={{ ...text2, color: 'var(--text)' }}>{t(lawyer ? 'matters.limitWait' : 'matters.limitAsk', { to: m.requestedHoursTo, sum: f.money(m.requestedHoursTo * m.rate) })}</p>
              <p style={text2}>{m.limitReason}</p>
              {!lawyer && (
                <div style={{ ...row, marginTop: 12 }}>
                  <button type="button" disabled={busy} onClick={() => act({ action: 'limit/accept' })} style={goldBtn}>{t('matters.limitYes')}</button>
                  <button type="button" disabled={busy} onClick={() => act({ action: 'limit/decline' })} style={ghostBtn}>{t('matters.limitNo')}</button>
                </div>
              )}
            </div>
          )}

          {m.running && !m.running.pausedAt && !lawyer && <p style={{ ...text2, marginTop: 12, color: 'var(--success)' }}>{t('matters.workingNow', { clock })}</p>}
          {lawyer && !form && (
            <div style={{ ...row, marginTop: 16 }}>
              {m.status === 'active' && (m.running
                ? <button type="button" onClick={() => setForm('stop')} style={{ ...goldBtn, fontVariantNumeric: 'tabular-nums' }}><StopRounded sx={{ fontSize: 20 }} /> {t('matters.stop')} {clock}</button>
                : <button type="button" disabled={busy} onClick={() => act({ action: 'start' })} style={goldBtn}><PlayArrowRounded sx={{ fontSize: 20 }} /> {t('matters.start')}</button>)}
              {m.status === 'active' && m.running && <button type="button" disabled={busy} onClick={() => act({ action: m.running.pausedAt ? 'resume' : 'pause' })} style={ghostBtn}>{t(m.running.pausedAt ? 'matters.resume' : 'matters.pause')}</button>}
              {m.status === 'active' && <button type="button" onClick={() => setForm('manual')} style={ghostBtn}>{t('matters.manual')}</button>}
              {/* Счёт виден всегда: без записанного времени кнопка объясняет, почему она неактивна */}
              {(m.unbilledMinutes > 0 || m.status === 'active') && <button type="button" disabled={busy || !m.unbilledMinutes} title={m.unbilledMinutes ? undefined : t('matters.billNoneHint')} onClick={() => act({ action: 'invoices' })} style={{ ...ghostBtn, ...(m.unbilledMinutes ? {} : { opacity: 0.55, cursor: 'not-allowed' }) }}>{m.unbilledMinutes ? t('matters.bill', { sum: sumOf(m.unbilledMinutes) }) : t('matters.billNone')}</button>}
              <Link to={`/lawyer/clients/${other.id}?month=${new Date().toISOString().slice(0, 7)}`} style={{ ...ghostBtn, textDecoration: 'none' }}>{t('matters.reportBtn')}</Link>
              {m.status === 'active' && m.caseShared && <Link to={`/lawyer/matters/${m.id}/case`} title={m.caseWaitingSince ? t('matters.caseWaits', { when: daysAway(m.caseWaitingSince, language) }) : undefined} style={{ ...ghostBtn, textDecoration: 'none', ...(m.caseWaitingSince ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : {}) }}>{t('matters.openCase')}{m.caseWaitingSince ? ` · ${t('matters.caseNew')}` : ''}</Link>}
              {m.status !== 'declined' && m.status !== 'offered' && <Link to={`/lawyer/matters/${m.id}/board`} style={{ ...ghostBtn, textDecoration: 'none' }}>{t('matters.board')}</Link>}
              {m.status === 'active' && <Link to={`/lawyer/ai?matter=${m.id}`} style={{ ...ghostBtn, textDecoration: 'none' }}>{t('dashboard.askAI')}</Link>}
            </div>
          )}
          {form === 'stop' && <WorkForm timer minutes={ticking} busy={busy} onSave={(body) => act({ action: 'stop', body })} onCancel={() => setForm(null)} />}
          {form === 'manual' && <WorkForm minutes={30} busy={busy} onSave={(body) => act({ action: 'entries', body })} onCancel={() => setForm(null)} />}
          {form === 'limit' && <LimitForm matter={m} busy={busy} onSave={(body) => act({ action: 'limit', body })} onCancel={() => setForm(null)} />}

          {m.invoices.length > 0 && (
            <ul style={{ listStyle: 'none', margin: '18px 0 0', padding: 0 }}>
              {m.invoices.map((i) => (
                <li key={i.id} style={{ borderTop: '1px solid var(--border)' }}>
                  <Link to={`/invoices/${i.id}`} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '2px 16px', padding: '10px 0', color: 'var(--text)', textDecoration: 'none', fontSize: 15 }}>
                    <span style={{ textDecoration: 'underline', textUnderlineOffset: 3, textDecorationColor: 'var(--border-strong)' }}>{t('matters.invoiceNo', { n: i.id })}</span>
                    <span><span style={{ marginRight: 12, fontSize: 13, color: INVOICE_COLOR[i.status] }}>{t(`matters.invoice_${i.status}`)}</span>{!lawyer && i.status === 'sent' ? <span className="console-btn primary" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 36 }}>{t('matters.pay', { sum: f.money(i.amount) })}</span> : f.money(i.amount)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {m.entries.length > 0 && (
            <details style={{ marginTop: 14 }}>
              <summary style={{ cursor: 'pointer', fontSize: 14, color: 'var(--text2)', padding: '12px 0' }}>{t('matters.worksDone', { n: m.entries.length })}</summary>
              <DayStrip entries={m.entries} format={f} />
              <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
                {m.entries.map((e) => (
                  <li key={e.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14, minHeight: 44, padding: '6px 0', borderTop: '1px solid var(--border)', fontSize: 14, color: 'var(--text)' }}>
                    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{e.call ? t('matters.callNote') : e.note}<span style={{ display: 'block', fontSize: 12.5, color: 'var(--text2)' }}>{f.day(e.startedAt)}{e.manual && ` · ${t('matters.manualMark')}`}{e.paidApart && ` · ${t('matters.paidApart')}`}</span></span>
                    <span style={{ ...row, flexWrap: 'nowrap', whiteSpace: 'nowrap' }}>{f.time(e.minutes)}
                      {lawyer && !e.invoiceId && <button type="button" disabled={busy} onClick={() => window.confirm(t('matters.removeConfirm')) && act({ entryId: e.id })} style={{ ...linkBtn, fontSize: 13 }}>{t('matters.remove')}</button>}
                    </span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {/* Материалы дела: клиент решает сам, юрист видит только открытое */}
          {m.status === 'active' && !lawyer && !share && m.caseId && (
            <p style={{ ...text2, margin: '14px 0 0', paddingTop: 12, borderTop: '1px solid var(--border)', fontSize: 13 }}>
              {t(m.caseShared ? 'matters.shareOn' : 'matters.shareOff')} <Link to={`/cases/${m.caseId}`} style={{ color: 'var(--accent)' }}>{t('cabinet.openCase')}</Link>
            </p>
          )}
          {m.status === 'active' && lawyer && (
            <p style={{ ...text2, marginTop: 14 }}>
              {!m.caseShared && t('matters.caseClosed')}{!m.unbilledMinutes && <>{!m.caseShared && ' · '}{t('matters.billNoneHint')}</>}
            </p>
          )}

          {m.status === 'active' && !form && (
            <div style={{ ...row, gap: '0 20px', marginTop: 8 }}>
              {lawyer && !m.requestedHoursTo && <button type="button" onClick={() => setForm('limit')} style={linkBtn}>{t('matters.needMore')}</button>}
              <button type="button" disabled={busy} onClick={finish} style={{ ...linkBtn, color: 'var(--text2)' }}>{t('matters.finish')}</button>
            </div>
          )}
        </>
      )}
    </Wrap>
  );
};

export default MatterCard;
