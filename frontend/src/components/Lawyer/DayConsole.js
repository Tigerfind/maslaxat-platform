import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { PauseRounded } from '@mui/icons-material';
import { StopRounded, PlayArrowRounded } from '../UI/iconSet';
import { toast } from 'react-toastify';
import matterService from '../../services/matterService';
import { useElapsed } from '../Matters/MatterCard';
import { errorText, matterFormat } from '../Matters/matterUi';
import { useTranslation } from '../../i18n';
import { daysAway } from '../../utils/nearDate';

const START = 8, END = 20, SWEEP = 300, R = 150, ARC = (2 * Math.PI * R * SWEEP) / 360;
const frac = (hour) => (Math.min(END, Math.max(START, hour)) - START) / (END - START);
// Точка на дуге в процентах от стороны циферблата: дуга открыта снизу, 8:00 слева, 20:00 справа
export const dialPoint = (hour, r = R) => {
  const a = ((120 + SWEEP * frac(hour)) * Math.PI) / 180;
  return { left: `${(200 + r * Math.cos(a)) / 4}%`, top: `${(200 + r * Math.sin(a)) / 4}%` };
};
// Обратно: смещение указателя от центра циферблата → час с шагом 30 минут (за краями дуги — ближайший край)
export const dialHour = (dx, dy) => {
  const a = (((Math.atan2(dy, dx) * 180) / Math.PI - 120) % 360 + 360) % 360;
  const part = a <= SWEEP ? a / SWEEP : a < SWEEP + (360 - SWEEP) / 2 ? 1 : 0;
  return START + Math.round(part * (END - START) * 2) / 2;
};
const hhmm = (hour) => `${String(Math.floor(hour)).padStart(2, '0')}:${hour % 1 ? '30' : '00'}`;
const hourOf = (value) => { const d = new Date(value); return d.getHours() + d.getMinutes() / 60; };
const isToday = (value) => new Date(value).toDateString() === new Date().toDateString();
// Записанные минуты за сегодня и с понедельника: по всем делам, закрытые тоже считаются
export const workedOf = (list, now = Date.now()) => {
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const week = new Date(day); week.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  const since = (from) => (list || []).flatMap((m) => m.entries).filter((e) => new Date(e.startedAt) >= from).reduce((sum, e) => sum + e.minutes, 0);
  return { today: since(day), week: since(week) };
};

/** Пульт юриста: дуга рабочего дня со встречами и сроками, таймер в центре, дела строками со шкалой часов. */
const DayConsole = () => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  const { data: list } = useQuery(['matters', undefined], () => matterService.list(), { staleTime: 30000 });
  const { data: day } = useQuery('lawyer-deadlines', matterService.deadlines, { staleTime: 30000 });
  const active = (list || []).filter((m) => m.status === 'active');
  const running = active.find((m) => m.running);
  const [pickedId, setPickedId] = useState(null);
  const current = running || active.find((m) => m.id === pickedId) || active[0];
  const { clock, minutes: ticking } = useElapsed(running?.running);
  const paused = Boolean(running?.running.pausedAt);
  // идущий таймер входит в итоги, только если начат сегодня: вчерашний забытый день не раздувает
  const worked = workedOf(list, now), live = running ? ticking : 0;
  const pause = useMutation(() => matterService.act(running.id, paused ? 'resume' : 'pause'), { onSuccess: () => cache.invalidateQueries('matters'), onError: (err) => toast.error(errorText(err, t)) });
  const start = useMutation(() => matterService.act(current.id, 'start'), { onSuccess: () => cache.invalidateQueries('matters'), onError: (err) => toast.error(errorText(err, t)) });

  const time = (value) => new Date(value).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' });
  const events = [
    ...(day?.consultations || []).filter((c) => isToday(c.startAt)).map((c) => ({ id: `c${c.id}`, cid: c.id, day: new Date(c.startAt).toLocaleDateString('sv'), name: c.client || '', hour: hourOf(c.startAt), kind: 'call', text: t('matters.dialCall', { time: time(c.startAt), name: c.client || '' }), to: '/lawyer/schedule' })),
    ...(day?.deadlines || []).filter((d) => isToday(d.dueAt)).map((d) => ({ id: `d${d.id}`, hour: hourOf(d.dueAt), kind: 'deadline', text: t('matters.dialDeadline', { title: d.title, name: d.client || '' }), to: '/lawyer/deadlines' })),
  ].sort((a, b) => a.hour - b.hour);
  const [eventId, setEventId] = useState(null);
  // Перенос встречи: метку тянут по дуге (или стрелками), потом подтверждают. Свободно ли время, решает сервер.
  // shortcut: день и час берутся по часам браузера, для юриста в другом часовом поясе нужен пересчёт в ташкентское время
  const [move, setMove] = useState(null); // { id, cid, day, name, hour }
  const dial = useRef(null), dragging = useRef(null);
  const moveTo = (e, hour) => setMove(hour === Math.round(e.hour * 2) / 2 ? null : { ...e, hour });
  const hourAt = (p) => { const b = dial.current.getBoundingClientRect(); return dialHour(p.clientX - b.left - b.width / 2, p.clientY - b.top - b.height / 2); };
  const dragProps = (e) => e.kind !== 'call' ? {} : {
    style: { ...dialPoint(move?.id === e.id ? move.hour : e.hour), touchAction: 'none', cursor: 'grab' },
    onPointerDown: (p) => { dragging.current = e.id; p.currentTarget.setPointerCapture?.(p.pointerId); },
    onPointerMove: (p) => dragging.current === e.id && moveTo(e, hourAt(p)),
    onPointerUp: () => { dragging.current = null; },
    onKeyDown: (k) => {
      const step = { ArrowRight: 0.5, ArrowLeft: -0.5 }[k.key];
      if (step) { k.preventDefault(); moveTo(e, Math.min(END, Math.max(START, (move?.id === e.id ? move.hour : Math.round(e.hour * 2) / 2) + step))); }
    },
  };
  const reschedule = useMutation(() => matterService.moveConsultation(move.cid, move.day, hhmm(move.hour)), {
    onSuccess: () => { toast.success(t('matters.dialMoved')); setMove(null); cache.invalidateQueries('lawyer-deadlines'); },
    onError: (err) => { toast.error(errorText(err, t)); setMove(null); },
  });
  const hourNow = hourOf(now);
  const shown = events.find((e) => e.id === eventId) || events.find((e) => e.hour >= hourNow) || events[0];

  return (
    <section className="console" aria-label={t('matters.dialTitle')}>
      <div className="console-dial" ref={dial}>
        <svg aria-hidden="true" viewBox="0 0 400 400" fill="none">
          <circle cx="200" cy="200" r={R} stroke="var(--border-strong)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${ARC} 1000`} transform="rotate(120 200 200)" />
          <circle cx="200" cy="200" r={R} stroke="var(--accent)" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${ARC * frac(hourNow)} 1000`} transform="rotate(120 200 200)" />
        </svg>
        {[8, 11, 14, 17, 20].map((h) => <span key={h} className="console-hour" aria-hidden="true" style={dialPoint(h, 182)}>{h}:00</span>)}
        {events.map((e) => (
          <button key={e.id} type="button" className={`console-mark ${e.kind}${shown?.id === e.id ? ' picked' : ''}`} style={dialPoint(e.hour)} aria-label={e.text} aria-pressed={shown?.id === e.id} onClick={() => setEventId(e.id)} {...dragProps(e)}><i /></button>
        ))}
        <div className="console-center">
          <p className="console-label">{paused ? t('matters.dialPaused') : running ? t('matters.dialRunning') : t('matters.dialIdle')}</p>
          <p className={`console-clock${running && !paused ? ' on' : ''}`}>{running ? clock : '0:00:00'}</p>
          <p className="console-matter">{current ? current.title : t('matters.dialNoMatters')}</p>
          {running
            ? <span className="console-pair"><button type="button" className="console-go ghost" aria-label={t(paused ? 'matters.resume' : 'matters.pause')} title={t(paused ? 'matters.resume' : 'matters.pause')} disabled={pause.isLoading} onClick={() => pause.mutate()}>{paused ? <PlayArrowRounded /> : <PauseRounded />}</button><button type="button" className="console-go" aria-label={t('matters.dialStop', { n: ticking })} title={t('matters.dialStop', { n: ticking })} onClick={() => navigate('/lawyer/matters')}><StopRounded /></button></span>
            : <button type="button" className="console-go" aria-label={t('matters.start')} title={t('matters.start')} disabled={!current || start.isLoading} onClick={() => start.mutate()}><PlayArrowRounded /></button>}
        </div>
      </div>

      <div className="console-side">
        <p className="console-event" aria-live="polite">
          {move ? <>
            {t('matters.dialMove', { name: move.name, time: hhmm(move.hour) })}{' '}
            <button type="button" className="thread-action" disabled={reschedule.isLoading} onClick={() => reschedule.mutate()}>{t('matters.dialMoveYes')}</button>
            <button type="button" className="thread-action" onClick={() => setMove(null)}>{t('common.cancel')}</button>
          </> : shown ? <Link to={shown.to}>{shown.text}</Link> : t('matters.dialNoEvents')}
          {!move && shown?.kind === 'call' && <small className="console-tip">{t('matters.dialDragTip')}</small>}
        </p>
        {list && <p className="console-worked">{t('matters.workedToday')} <b>{f.time(worked.today + (running && isToday(running.running.startedAt) ? live : 0))}</b><span aria-hidden="true"> · </span>{t('matters.workedWeek')} <b>{f.time(worked.week + live)}</b></p>}
        <h2 className="console-h">{t('matters.dialMatters')}</h2>
        {list && !active.length && <p className="console-empty">{t('matters.dialNoMatters')} <Link to="/lawyer/matters">{t('matters.dialOpen')}</Link></p>}
        {/* клиент открыл материалы, юрист ещё не смотрел: строка-ссылка над делами, а не внутри кнопки дела */}
        {active.filter((m) => m.caseWaitingSince).map((m) => (
          <Link key={`w${m.id}`} to={`/lawyer/matters/${m.id}/case`} className="console-wait">
            <b>{m.client?.name}</b> {t('matters.caseWaits', { when: daysAway(m.caseWaitingSince, language) })}
          </Link>
        ))}
        {active.map((m) => {
          const spent = m.minutes + (m.running ? ticking : 0), share = Math.min(100, (spent / (m.hoursTo * 60)) * 100);
          return (
            <button key={m.id} type="button" className={`console-row${current?.id === m.id ? ' picked' : ''}`} aria-pressed={current?.id === m.id} disabled={Boolean(running)} onClick={() => setPickedId(m.id)}>
              <span className="console-row-top">
                <span className="console-row-main"><b>{m.title}</b><span>{[m.client?.name, m.stage && t(`stages.${m.stage}`)].filter(Boolean).join(' · ')}</span></span>
                <span className="console-row-hours">{t('matters.dialCap', { spent: f.time(spent), cap: m.hoursTo })}</span>
              </span>
              <span className="console-meter" aria-hidden="true"><i className={share >= 80 ? 'hot' : undefined} style={{ width: `${share}%` }} /></span>
            </button>
          );
        })}
        {active.length > 0 && <p className="console-foot">{running ? t('matters.dialStopHint') : t('matters.dialPick')} <Link to="/lawyer/matters">{t('matters.dialOpen')}</Link></p>}
      </div>
    </section>
  );
};

export default DayConsole;
