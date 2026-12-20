import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from 'react-query';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import { specLabel } from '../../utils/specLabel';
import Icon from '../../components/UI/Icon';
import SwipeRow from '../../components/UI/SwipeRow';
import './lawyerRow.css';

/** Из свободного времени дня — не больше четырёх точек, равномерно: утро, день и вечер видно сразу, а не четыре соседних получаса. */
export const spread = (slots, n = 4) => (slots.length <= n ? slots : Array.from({ length: n }, (_, i) => slots[Math.round((i * (slots.length - 1)) / (n - 1))]));

const locale = () => document.documentElement.lang || 'ru';
const dayName = (iso) => {
  const days = Math.round((new Date(`${iso}T00:00:00`) - new Date(new Date().toDateString())) / 864e5);
  const text = days < 2 ? new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(days, 'day') : new Date(`${iso}T12:00:00`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Свободное время дня точками на нити: нажал — запись открылась уже с ним. day: { date, slots } из available-slots. */
export const FreeTime = ({ day, waiting, name, onPick }) => {
  const { t } = useTranslation();
  if (waiting) return <div className="law-time wait" aria-hidden="true"><span /><ol><li /><li /><li /><li /></ol></div>;
  if (!day) return null;
  return (
    <div className="law-time">
      <span>{t('lawyers.freeAt')} {dayName(day.date).toLowerCase()}</span>
      <ol>{spread(day.slots).map((s) => (
        <li key={s.time}><button type="button" onClick={() => onPick({ date: day.date, time: s.time })} aria-label={`${t('lawyers.bookConsultation')}: ${name}, ${dayName(day.date)}, ${s.clientTime || s.time}`}>{s.clientTime || s.time}</button></li>
      ))}</ol>
    </div>
  );
};

/**
 * Юрист в списке на телефоне. Отвечает по порядку: кто это, можно ли доверять, когда свободен, сколько стоит.
 * Нажал на время — запись открылась уже с ним; нажал на строку — профиль; смахнул влево — избранное.
 */
const LawyerRow = ({ lawyer, avatar, formats, minutes, fav, canFav, onFav, onOpen, onBook }) => {
  const { t } = useTranslation();
  const box = useRef(null);
  const [seen, setSeen] = useState(false); // время спрашиваем, только когда строка дошла до экрана
  useEffect(() => {
    if (!window.IntersectionObserver) { setSeen(true); return undefined; }
    const eye = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); eye.disconnect(); } }, { rootMargin: '120px' });
    eye.observe(box.current);
    return () => eye.disconnect();
  }, []);
  const duration = minutes || 60;
  const { data, isLoading } = useQuery(['free-time', lawyer.id, duration], () => api.get(`/lawyers/${lawyer.id}/available-slots`, { params: { duration, clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }).then((r) => r.data), { enabled: seen && lawyer.isAvailable, staleTime: 60000, retry: false });
  const day = data?.dates?.find((d) => d.slots.length > 0);
  const waiting = lawyer.isAvailable && (!seen || isLoading);
  const rating = Number(lawyer.rating) || 0;
  const years = Number(lawyer.experience) || 0;
  const facts = [
    years > 0 && `${t('lawyers.practice')} ${new Intl.NumberFormat(locale(), { style: 'unit', unit: 'year', unitDisplay: 'long' }).format(years)}`,
    lawyer.reviewsCount > 0 && `${t('lawyers.reviewsLabel')}: ${lawyer.reviewsCount}`,
    lawyer.completedConsultations > 0 && `${t('lawyers.solved')}: ${lawyer.completedConsultations}`,
  ].filter(Boolean);
  const favLabel = t(fav ? 'lawyers.removeFavoriteAria' : 'lawyers.addFavoriteAria').replace('{name}', lawyer.name);
  return (
    <SwipeRow className="law-row" stays label={t(fav ? 'lawyers.unfav' : 'lawyers.fav')} off={!canFav} onSwipe={() => onFav({ stopPropagation() {} }, lawyer.id)}>
      <article ref={box} onClick={(e) => { if (!e.target.closest('button')) onOpen(lawyer.id); }}>
        <header>
          {avatar}
          <div>
            <button type="button" className="law-name" onClick={() => onOpen(lawyer.id)} aria-label={t('lawyers.openProfileAria').replace('{name}', lawyer.name)}>{lawyer.name}</button>
            <p>{(lawyer.specializations || []).slice(0, 2).map((s) => specLabel(t, s)).join(', ')}</p>
          </div>
          <button type="button" className="law-fav" disabled={!canFav} aria-pressed={fav} aria-label={favLabel} onClick={(e) => onFav(e, lawyer.id)}><Icon name="heart" size={22} /></button>
        </header>
        <p className="law-facts">{rating > 0 ? <b aria-label={t('lawyers.ratingAria').replace('{rating}', rating.toFixed(1))}>★ {rating.toLocaleString(locale(), { minimumFractionDigits: 1 })}</b> : <b>{t('lawyers.newOnPlatform')}</b>}{facts.map((f) => <span key={f}>{f}</span>)}</p>
        <FreeTime day={day} waiting={waiting} name={lawyer.name} onPick={(slot) => onBook(lawyer, { ...slot, duration })} />
        {!waiting && !day && <p className="law-none">{t(lawyer.isAvailable ? 'lawyers.hoursNotSet' : 'lawyers.unavailable')}</p>}
        <footer>
          <p><b>{Math.round(((lawyer.priceFrom || 0) * duration) / 60).toLocaleString('ru-RU')} {t('lawyers.sum')}</b>{minutes && <> {t('lawyers.perMin').replace('{n}', minutes)}</>}<small>{formats.map((f) => f.label).join(', ')}</small></p>
          {lawyer.isAvailable && <button type="button" className="law-book" onClick={() => onBook(lawyer)}>{t(day ? 'lawyers.otherTime' : 'lawyers.bookConsultation')}</button>}
        </footer>
      </article>
    </SwipeRow>
  );
};

export default LawyerRow;
