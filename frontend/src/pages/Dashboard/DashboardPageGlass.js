import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, LinearProgress } from '@mui/material';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import CaseThread, { dayUnit } from '../../components/Thread/CaseThread';
import PathLine from '../../components/Thread/PathLine';
import { useSelector } from 'react-redux';
import { daysAway, nearDate } from '../../utils/nearDate';
import { formatDateTime, OfflineAlert, PageState, PrimaryButton } from '../../components/Client/CabinetUI';
import clientService from '../../services/clientService';
import { canOpenMeeting, launchConsultation } from '../../services/meetingLauncher';
import { useTranslation } from '../../i18n';
import Icon from '../../components/UI/Icon';
import ScriptHint from '../../components/ScriptHint';
import { markStage, stageOf } from '../../utils/clientStage';
import { useNews } from '../../utils/news';
import { useMenu } from '../../components/GlassKit/MenuTree';
import useOnlineStatus from '../../hooks/useOnlineStatus';

const DAY = 86400000;
const countDown = (value, language) => {
  const ms = new Date(value).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const minutes = Math.ceil(ms / 60000);
  return new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(minutes < 60 ? minutes : Math.ceil(minutes / 60), minutes < 60 ? 'minute' : 'hour');
};
// «Завязать узелок» = поставить напоминания за три дня и за день; прошедшие сервер не ставит
const KNOT_REMINDERS = [{ intervalMinutes: 4320 }, { intervalMinutes: 1440 }, { intervalMinutes: 60 }];

const DashboardPageGlass = () => {
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const online = useOnlineStatus();
  const userName = useSelector((s) => s.auth.user?.name)?.split(' ')[0];
  const userId = useSelector((s) => s.auth.user?.id);
  const [state, setState] = useState({ loading: true, data: null, error: null, refreshing: false });
  const [tying, setTying] = useState(false);
  const [, setClock] = useState(0);

  const load = async (background = false) => {
    setState((s) => ({ ...s, loading: !background, refreshing: background, error: null }));
    try { setState({ loading: false, refreshing: false, data: await clientService.dashboard.getDashboard(), error: null }); }
    catch (error) { setState((s) => ({ ...s, loading: false, refreshing: false, error })); }
  };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useNews(() => load(true));
  const menu = useMenu('client');
  const offers = [...(menu?.cases || []).filter((c) => c.work?.status === 'offered').map((c) => [c.title, `/cases/${c.id}`]), ...(menu?.offers || []).map((o) => [o.title, '/cases'])];
  useEffect(() => { const timer = setInterval(() => setClock((value) => value + 1), 30000); return () => clearInterval(timer); }, []);

  const d = state.data || {};
  useEffect(() => { if (state.data) markStage(userId, stageOf(state.data)); }, [state.data, userId]); // меню открывает разделы дела и юриста
  const [question, setQuestion] = useState('');
  const ask = (e) => { e.preventDefault(); if (question.trim()) navigate('/ai-chat', { state: { autoSend: question.trim() } }); };
  const today = new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  const day = (value) => formatDateTime(value, language, { dateStyle: undefined, timeStyle: undefined, day: 'numeric', month: 'long' });
  const links = [[t('cases.dashboardCta'), () => navigate('/cases', { state: { create: true } })], [t('draft.title'), () => navigate('/draft')], [t('cabinet.findLawyer'), () => navigate('/lawyers')], [t('cabinet.uploadDocument'), () => navigate('/documents')]];

  // Петля на нити: ближайший срок. Узелок завязан, пока по сроку ждут отправки напоминания.
  const [first, ...later] = d.upcomingDeadlines || [];
  const waiting = (first?.reminders || []).filter((r) => r.state === 'scheduled' && new Date(r.remindAt) > new Date()).sort((a, b) => new Date(a.remindAt) - new Date(b.remindAt));
  const tie = async () => {
    setTying(true);
    try { await clientService.cabinet.updateDeadline(first.clientCaseId, first.id, { reminders: waiting.length ? [] : KNOT_REMINDERS }); await load(true); }
    catch { toast.error(t('cabinet.knotError')); }
    setTying(false);
  };
  const daysLeft = first ? Math.max(0, Math.ceil((new Date(first.dueAt) - Date.now()) / DAY)) : 0;
  const knot = first ? {
    value: daysLeft || '', unit: daysLeft ? dayUnit(daysLeft, t, language) : t('cabinet.knotToday'), action: first.clientCaseId && { label: t('cabinet.openCase'), onClick: () => navigate(`/cases/${first.clientCaseId}`) }, tied: waiting.length > 0, onToggle: tie, busy: tying, label: t('cabinet.knotLabel'),
    title: t('cabinet.knotUntil', { title: first.title }),
    note: [first.clientCase?.title, t('cabinet.knotLastDay', { date: day(first.dueAt) })].filter(Boolean).join(' · '),
    hint: waiting.length ? t('cabinet.knotTied', { dates: [...new Set(waiting.map((r) => day(r.remindAt)))].join(', ') }) : t('cabinet.knotUntied'),
  } : { value: <Icon name="plus" size={26} />, onToggle: () => navigate('/cases', { state: { create: true } }), label: t('cases.dashboardCta'), title: t('cabinet.knotEmptyTitle'), note: t('cabinet.knotEmptyNote') };

  const next = d.nextConsultation;
  const todo = Object.entries(d.onboarding || {}).filter(([, done]) => !done);
  const recent = [...(d.recentDocuments || []).slice(0, 3).map((doc) => [doc.id, doc.name, day(doc.updatedAt || doc.createdAt)]), ...(d.recentPayments || []).slice(0, 3).map((p) => [p.id, p.description || t('payments.consultation'), `${Number(p.amount || 0).toLocaleString(language)} UZS`])];
  const line = { display: 'flex', justifyContent: 'space-between', gap: 16, padding: '6px 0', fontSize: 15, color: 'var(--text)' };
  // История дела на нити: последние события по делам, полная история — на странице дела
  const events = (d.recentEvents || []).filter((ev, i, all) => t(`caseEvents.${ev.eventType}`) !== `caseEvents.${ev.eventType}` && !(all[i - 1]?.eventType === ev.eventType && all[i - 1]?.clientCaseId === ev.clientCaseId)).slice(0, 4); // одинаковые подряд — одной строкой
  const nodes = [
    // Встреча стоит в «Ближайшем»; на нить она выходит, когда в неё уже можно войти
    next?.access?.canJoin && {
      id: 'next', when: next.status === 'in_progress' ? t('cabinet.threadNow') : [formatDateTime(next.scheduledStartAt || `${next.preferredDate}T${next.preferredTime}`, language), countDown(next.scheduledStartAt, language)].filter(Boolean).join(' · '),
      title: `${t('cabinet.nextConsultation')}: ${next.lawyer?.name || next.lawyerName || ''}`,
      actions: [...(next.access?.canJoin && canOpenMeeting(next) ? [{ label: t('cabinet.join'), onClick: () => launchConsultation(next, navigate) }] : []), { label: t('cabinet.details'), onClick: () => navigate(`/consultations/${next.id}`) }],
    },
    ...later.slice(0, 3).map((x) => ({ id: x.id, when: `${t('cabinet.threadDeadline')} · ${day(x.dueAt)} · ${daysAway(x.dueAt, language)}`, title: x.title, note: x.clientCase?.title, actions: [{ label: t('cabinet.threadAllDeadlines'), onClick: () => navigate('/deadlines') }] })),
    todo.length > 0 && { id: 'todo', title: t('cabinet.threadSetup'), count: todo.length, body: <ul style={{ margin: '0 0 6px', paddingLeft: 18, fontSize: 15, lineHeight: 1.6, color: 'var(--text2)' }}>{todo.map(([key]) => <li key={key}>{t(`onboardingStatus.${key}`)}</li>)}</ul>, actions: [{ label: t('nav.settings'), onClick: () => navigate('/settings') }] },
    ...events.map((ev) => ({ id: `ev-${ev.id}`, when: nearDate(ev.createdAt, language), title: t(`caseEvents.${ev.eventType}`), note: ev.clientCase?.title })),
    !events.length && recent.length > 0 && { id: 'recent', title: t('cabinet.threadRecent'), body: <div style={{ marginBottom: 6 }}>{recent.map(([id, name, meta]) => <div key={id} style={line}><span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{name}</span><span style={{ whiteSpace: 'nowrap', color: 'var(--text2)' }}>{meta}</span></div>)}</div>, actions: [{ label: t('nav.documents'), onClick: () => navigate('/documents') }, { label: t('nav.payments'), onClick: () => navigate('/payments') }] },
  ].filter(Boolean);

  // «Ближайшее»: то, что раньше было счётчиками на нити; нить теперь только про события
  const n = (v) => Number(v) || 0;
  const hour = new Date().getHours();
  const hello = t(hour < 5 ? 'cabinet.helloNight' : hour < 12 ? 'cabinet.helloMorning' : hour < 18 ? 'cabinet.helloDay' : 'cabinet.helloEvening');
  const about = [first?.clientCase?.title, next?.lawyer?.name && t('cabinet.withLawyer', { name: next.lawyer.name })].filter(Boolean).join('. ');
  const near = [
    ...offers.map(([title, to]) => [t('trip.offerNear', { title }), t('trip.offerNote'), to]),
    next ? [nearDate(next.scheduledStartAt || `${next.preferredDate}T${next.preferredTime}`, language), `${t('cabinet.nextConsultation')}: ${next.lawyer?.name || next.lawyerName || ''}`, `/consultations/${next.id}`] : [t('cabinet.nearNoMeet'), t('cabinet.findLawyer'), '/lawyers', true],
    n(d.pendingPaymentsCount) ? [`${t('cabinet.pendingPayments')}: ${d.pendingPaymentsCount}`, t('cabinet.nearPay'), '/payments'] : [t('cabinet.nearPaid'), t('cabinet.nearPaidNote'), '/payments', true],
    n(d.unreadMessagesCount) > 0 && [`${t('cabinet.unreadMessages')}: ${d.unreadMessagesCount}`, t('cabinet.nearMsg'), '/messages'],
    n(d.documentsAttentionCount) > 0 && [`${t('cabinet.documentsAttention')}: ${d.documentsAttentionCount}`, t('nav.documents'), '/documents'],
    [`${t('cabinet.activeCases')}: ${n(d.activeCasesCount)}`, n(d.activeCasesCount) ? t('cabinet.nearCases') : t('cases.dashboardCta'), '/cases'],
  ].filter(Boolean);
  // Первый вход: дел, сроков и событий ещё нет. Вместо пустой нити — приглашение рассказать и путь, что будет дальше.
  const firstRun = !first && !n(d.activeCasesCount) && !events.length;
  const examples = t('cabinet.firstExamples');
  const steps = t('landing.steps');
  const waitingNow = near.filter(([, , path, filler]) => !filler && path !== '/cases');
  const firstView = <div className="first-run">
    <h2>{t('cabinet.firstTitle')}</h2>
    <p>{t('cabinet.firstNote')}</p>
    <form onSubmit={ask}>
      <textarea id="dash-ask" rows={3} maxLength={5000} aria-label={t('cases.askLabel')} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('cases.textPlaceholder')}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) ask(e); }} />
      <ScriptHint text={question} />
      <div>
        <span>{(Array.isArray(examples) ? examples : []).map((x) => <button key={x} type="button" onClick={() => { setQuestion(x); document.getElementById('dash-ask')?.focus(); }}>{x}</button>)}</span>
        <PrimaryButton type="submit" disabled={!question.trim()} sx={{ minHeight: 44, px: 3, flexShrink: 0 }}>{t('cabinet.askSubmit')}</PrimaryButton>
      </div>
    </form>
    <h3>{t('cabinet.firstNext')}</h3>
    <PathLine step={0} />
    <ol>{(Array.isArray(steps) ? steps : []).map((x, i) => <li key={x.title} className={i ? undefined : 'now'}><b>{x.title}</b>{x.desc}</li>)}</ol>
    <p className="first-or">{t('cabinet.firstOr')} {links.slice(1).map(([label, go]) => <button key={label} type="button" className="thread-action" onClick={go}>{label}</button>)}</p>
    {waitingNow.length > 0 && <aside className="thread-aside"><h2>{t('cabinet.near')}</h2>{waitingNow.map(([title, note, path]) => <button key={path + title} type="button" onClick={() => navigate(path)}><b>{title}</b><span>{note}</span></button>)}</aside>}
  </div>;
  const aside = <aside className="thread-aside"><h2>{t('cabinet.near')}</h2>{near.map(([title, note, path]) => <button key={path + title} type="button" onClick={() => navigate(path)}><b>{title}</b><span>{note}</span></button>)}</aside>;

  return <GlassShell active="/dashboard" title={userName ? `${hello}, ${userName}` : hello} subtitle={about || today}>
    <Box sx={{ maxWidth: 940, mx: 'auto' }}>
      <OfflineAlert online={online} text={t('cabinet.offline')} />
      {state.refreshing && <LinearProgress aria-label={t('common.loading')} sx={{ mb: 1 }} />}
      <PageState loading={state.loading} error={state.error} onRetry={() => load()}>
        {firstRun ? firstView : <>
          {/* Строка вопроса — первой: с вопроса к ИИ человек начинает чаще всего, нить ниже отвечает «что с моим делом» */}
          <form className="thread-ask" style={{ margin: '0 0 28px' }} onSubmit={ask}>
            <input id="dash-ask" aria-label={t('cases.askLabel')} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={t('cabinet.askLine')} />
            <PrimaryButton type="submit" disabled={!question.trim()} sx={{ borderRadius: '22px', px: 3, minHeight: 40 }}>{t('cabinet.askSubmit')}</PrimaryButton>
          </form>
        <CaseThread knot={knot} nodes={nodes} aside={aside} onPull={events.length ? () => navigate(`/cases/${events[0].clientCaseId}`) : undefined} pullLabel={t('cabinet.threadPullCase')} defaultOpen={next?.access?.canJoin ? 'next' : undefined}>
          <Box sx={{ display: 'flex', gap: { xs: 1, sm: 3 }, flexWrap: 'wrap', mt: 1, pl: '20px' }}>
            {links.map(([label, go]) => <button key={label} type="button" className="thread-action" style={{ marginRight: 0 }} onClick={go}>{label}</button>)}
          </Box>
        </CaseThread></>}
      </PageState>
    </Box>
  </GlassShell>;
};

export default DashboardPageGlass;
