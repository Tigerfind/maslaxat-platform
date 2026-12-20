import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { toast } from 'react-toastify';
import matterService from '../../services/matterService';
import { useElapsed } from '../Matters/MatterCard';
import { errorText, matterFormat } from '../Matters/matterUi';
import { useTranslation } from '../../i18n';
import { daysAway } from '../../utils/nearDate';

const START = 8, END = 20;
const frac = (hour) => (Math.min(END, Math.max(START, hour)) - START) / (END - START);
// Место часа на нити дня: слева 8:00, справа 20:00; раннее и позднее лежит у края
export const dayLeft = (hour) => `${frac(hour) * 100}%`;
// Обратно: место пальца на нити → час с шагом 30 минут
export const dayHour = (x, width) => START + Math.round(Math.min(1, Math.max(0, x / width)) * (END - START) * 2) / 2;
const hhmm = (hour) => `${String(Math.floor(hour)).padStart(2, '0')}:${hour % 1 ? '30' : '00'}`;
// Часы и день в поясе юриста, а не браузера: сервер понимает время переноса именно в нём. Без пояса — как на компьютере
const wall = (value, timeZone) => new Date(value).toLocaleString('sv-SE', { timeZone }); // «2026-12-17 15:30:00»
export const dayOf = (value, timeZone) => wall(value, timeZone).slice(0, 10);
export const hourOf = (value, timeZone) => { const s = wall(value, timeZone); return Number(s.slice(11, 13)) + Number(s.slice(14, 16)) / 60; };
// Записанные минуты за сегодня и с понедельника: по всем делам, закрытые тоже считаются
export const workedOf = (list, now = Date.now(), zone) => {
  const day = dayOf(now, zone);
  const monday = new Date(`${day}T00:00:00Z`); monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
  const week = monday.toISOString().slice(0, 10);
  const since = (from) => (list || []).flatMap((m) => m.entries).filter((e) => dayOf(e.startedAt, zone) >= from).reduce((sum, e) => sum + e.minutes, 0);
  return { today: since(day), week: since(week) };
};

/** День юриста: сверху таймер одной строкой, под ним нить дня со встречами и сроками, ниже дела со шкалой часов. */
const DayConsole = () => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const navigate = useNavigate();
  const cache = useQueryClient();
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(timer); }, []);
  const { data: list } = useQuery(['matters', undefined], () => matterService.list(), { staleTime: 30000 });
  const { data: day } = useQuery('lawyer-deadlines', matterService.deadlines, { staleTime: 30000 });
  const zone = day?.timezone, isToday = (value) => dayOf(value, zone) === dayOf(now, zone);
  const active = (list || []).filter((m) => m.status === 'active');
  const running = active.find((m) => m.running);
  const [pickedId, setPickedId] = useState(null);
  const current = running || active.find((m) => m.id === pickedId) || active[0];
  const { clock, minutes: ticking } = useElapsed(running?.running);
  const paused = Boolean(running?.running.pausedAt);
  // идущий таймер входит в итоги, только если начат сегодня: вчерашний забытый день не раздувает
  const worked = workedOf(list, now, zone), live = running ? ticking : 0;
  const pause = useMutation(() => matterService.act(running.id, paused ? 'resume' : 'pause'), { onSuccess: () => cache.invalidateQueries('matters'), onError: (err) => toast.error(errorText(err, t)) });
  const start = useMutation(() => matterService.act(current.id, 'start'), { onSuccess: () => cache.invalidateQueries('matters'), onError: (err) => toast.error(errorText(err, t)) });

  const time = (value) => new Date(value).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit', timeZone: zone });
  const events = [
    ...(day?.consultations || []).filter((c) => isToday(c.startAt)).map((c) => ({ id: `c${c.id}`, cid: c.id, day: dayOf(c.startAt, zone), name: c.client || '', hour: hourOf(c.startAt, zone), kind: 'call', text: t('matters.dialCall', { time: time(c.startAt), name: c.client || '' }), to: '/lawyer/schedule' })),
    ...(day?.deadlines || []).filter((d) => isToday(d.dueAt)).map((d) => ({ id: `d${d.id}`, hour: hourOf(d.dueAt, zone), kind: 'deadline', text: t('matters.dialDeadline', { title: d.title, name: d.client || '' }), to: '/lawyer/deadlines' })),
  ].sort((a, b) => a.hour - b.hour);
  const [eventId, setEventId] = useState(null);
  // Перенос встречи: метку тянут по нити (или стрелками), потом подтверждают. Свободно ли время, решает сервер.
  const [move, setMove] = useState(null); // { id, cid, day, name, hour }
  const dial = useRef(null), dragging = useRef(null);
  const moveTo = (e, hour) => setMove(hour === Math.round(e.hour * 2) / 2 ? null : { ...e, hour });
  const hourAt = (p) => { const b = dial.current.getBoundingClientRect(); return dayHour(p.clientX - b.left, b.width); };
  const dragProps = (e) => e.kind !== 'call' ? {} : {
    style: { left: dayLeft(move?.id === e.id ? move.hour : e.hour), touchAction: 'none', cursor: 'grab' },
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
  const hourNow = hourOf(now, zone);
  const shown = events.find((e) => e.id === eventId) || events.find((e) => e.hour >= hourNow) || events[0];

  return (
    <section className="console" aria-label={t('matters.dialTitle')}>
      <div className="day-timer">
        {running ? <>
          <p className={`day-clock${paused ? '' : ' on'}`} role="timer">{clock}</p>
          <p className="day-what"><b>{running.title}</b><span>{paused ? t('matters.dialPaused') : running.client?.name}</span></p>
          <span className="day-do">
            <button type="button" className="console-btn" disabled={pause.isLoading} onClick={() => pause.mutate()}>{t(paused ? 'matters.resume' : 'matters.pause')}</button>
            <button type="button" className="console-btn primary" onClick={() => navigate('/lawyer/matters')}>{t('matters.dialStop', { n: ticking })}</button>
          </span>
        </> : <>
          <p className="day-what"><b>{t('matters.dialIdle')}</b><span>{current ? current.title : t('matters.dialNoMatters')}</span></p>
          {current && <span className="day-do"><button type="button" className="console-btn primary" disabled={start.isLoading} onClick={() => start.mutate()}>{t('matters.start')}</button></span>}
        </>}
      </div>

      <div className="day-line" ref={dial}>
        <i className="day-past" style={{ width: dayLeft(hourNow) }} />
        {hourNow > START && hourNow < END && <i className="day-now" style={{ left: dayLeft(hourNow) }} aria-hidden="true" />}
        {[8, 11, 14, 17, 20].map((h) => <span key={h} className="day-hour" aria-hidden="true" style={{ left: dayLeft(h) }}>{h}:00</span>)}
        {events.map((e) => (
          <button key={e.id} type="button" className={`console-mark ${e.kind}${shown?.id === e.id ? ' picked' : ''}`} style={{ left: dayLeft(e.hour) }} aria-label={e.text} aria-pressed={shown?.id === e.id} onClick={() => setEventId(e.id)} {...dragProps(e)}><i /></button>
        ))}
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
