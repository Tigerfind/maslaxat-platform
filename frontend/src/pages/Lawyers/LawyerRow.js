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

const FORMAT_KEY = { chat: 'chat', audio: 'audio', webrtc: 'video', video: 'video' };
/** «Чат, звонок, видео» — форматы одной строкой, без дублей webrtc/video. */
export const formatsText = (lawyer, t) => {
  const keys = [...new Set((lawyer.consultationFormats || []).map((f) => FORMAT_KEY[f]).filter(Boolean))];
  if (lawyer.zoomAvailable) keys.push('zoom');
  const text = keys.map((k) => t(`lawyerCatalog.fmt_${k}`)).join(', ');
  return text.charAt(0).toUpperCase() + text.slice(1);
};
const plural = (t, key, n) => t(`lawyerCatalog.${key}_${new Intl.PluralRules(locale()).select(n)}`, { n });
const initialsOf = (name = '') => name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '—';

/**
 * Юрист в каталоге, как в LinkedIn: кто, можно ли доверять, чем занимается — слева; цена, свободное время и запись — справа (на телефоне снизу).
 * Пустые поля не показываем. Вся карточка открывает профиль; смахнул влево — избранное.
 */
const LawyerRow = ({ lawyer, favReady, fav, favPending, onFav, onOpen, onBook }) => {
  const { t } = useTranslation();
  const box = useRef(null);
  const [seen, setSeen] = useState(false); // время спрашиваем, только когда карточка дошла до экрана
  const [broken, setBroken] = useState(false);
  useEffect(() => {
    if (!window.IntersectionObserver) { setSeen(true); return undefined; }
    const eye = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); eye.disconnect(); } }, { rootMargin: '120px' });
    eye.observe(box.current);
    return () => eye.disconnect();
  }, []);
  // цена в профиле за час, показываем за самую короткую встречу — так же считает запись
  const durations = (lawyer.consultationDurations || []).map(Number).filter((n) => n > 0);
  const minutes = durations.length ? Math.min(...durations) : null;
  const duration = minutes || 60;
  const { data, isLoading } = useQuery(['free-time', lawyer.id, duration], () => api.get(`/lawyers/${lawyer.id}/available-slots`, { params: { duration, clientTimezone: Intl.DateTimeFormat().resolvedOptions().timeZone } }).then((r) => r.data), { enabled: seen && lawyer.isAvailable, staleTime: 60000, retry: false });
  const day = data?.dates?.find((d) => d.slots.length > 0);
  const waiting = lawyer.isAvailable && (!seen || isLoading);
  const rating = Number(lawyer.rating) || 0;
  const years = Number(lawyer.experience) || 0;
  const langs = (lawyer.languages || []).map((code) => t('lawyerProfile.langNames')[code] || code);
  const meta = [
    rating > 0 && <b key="r" aria-label={t('lawyers.ratingAria').replace('{rating}', rating.toFixed(1))}>★ {rating.toLocaleString(locale(), { minimumFractionDigits: 1 })}</b>,
    lawyer.reviewsCount > 0 && plural(t, 'reviews', lawyer.reviewsCount),
    years > 0 && plural(t, 'years', years),
    langs.join(', '),
  ].filter(Boolean);
  const specs = (lawyer.specializations || []).map((sp) => specLabel(t, sp));
  // главное с первого взгляда: чем занимается и откуда — отдельными строками под именем
  const headline = lawyer.professionalTitle || specs.slice(0, 2).join(' · ');
  const job = lawyer.currentJob;
  const jobRest = [job?.startDate && `${job.startDate.slice(0, 4)} — ${t('lawyerCatalog.now')}`, lawyer.school].filter(Boolean);
  const skills = lawyer.skills?.length ? lawyer.skills : lawyer.professionalTitle ? specs : specs.slice(2);
  const price = Math.round(((lawyer.priceFrom || 0) * duration) / 60);
  const formats = formatsText(lawyer, t);
  const licensed = (lawyer.verifiedDocumentTypes || []).includes('license');
  const favLabel = !favReady ? t('lawyers.favoritesUnavailable') : t(fav ? 'lawyers.removeFavoriteAria' : 'lawyers.addFavoriteAria').replace('{name}', lawyer.name);
  return (
    <SwipeRow className="law-row" stays label={t(fav ? 'lawyers.unfav' : 'lawyers.fav')} off={!favReady || favPending} onSwipe={() => onFav({ stopPropagation() {} }, lawyer.id)}>
      <article ref={box} className="law-card" onClick={(e) => { if (!e.target.closest('button')) onOpen(lawyer.id); }}>
        <button type="button" tabIndex={-1} className="law-av" aria-label={t('lawyers.openProfileAria').replace('{name}', lawyer.name)} onClick={() => onOpen(lawyer.id)}>
          {initialsOf(lawyer.name)}
          {lawyer.avatar && !broken && <img src={lawyer.avatar} alt="" loading="lazy" decoding="async" data-testid={`lawyer-avatar-${lawyer.id}`} onError={() => setBroken(true)} />}
        </button>
        <div className="law-main">
          <div className="law-head">
            <button type="button" className="law-name" onClick={() => onOpen(lawyer.id)}>{lawyer.name}</button>
            {licensed && <span className="law-ok">✓ {t('lawyerCatalog.licensed')}</span>}
            {lawyer.online === true && <span className="law-online">{t('lawyers.onlineNow')}</span>}
            <button type="button" className="law-fav" disabled={!favReady || favPending} aria-pressed={fav} aria-label={favLabel} onClick={(e) => onFav(e, lawyer.id)}><Icon name="heart" size={20} /></button>
          </div>
          {meta.length > 0 && <p className="law-meta">{meta.map((m, i) => <span key={i}>{m}</span>)}</p>}
          {headline && <h3 className="law-title">{headline}</h3>}
          {lawyer.region && <p className="law-where"><Icon name="pin" size={13} />{lawyer.region}</p>}
          {lawyer.description && <p className="law-about">{lawyer.description}</p>}
          {(job || jobRest.length > 0) && <p className="law-job">{job && <b>{[job.position, job.organization].filter(Boolean).join(', ')}</b>}{jobRest.map((x) => <span key={x}>{x}</span>)}</p>}
          {skills.length > 0 && <ul className="law-skills">{skills.slice(0, 4).map((s) => <li key={s}>{s}</li>)}{skills.length > 4 && <li className="more">+{skills.length - 4}</li>}</ul>}
        </div>
        <aside className="law-side">
          {price > 0 && <p className="law-price"><b>{price.toLocaleString('ru-RU')}</b> {t('lawyerCatalog.per', { n: duration })}</p>}
          {formats && <p>{formats}</p>}
          {onBook && <FreeTime day={day} waiting={waiting} name={lawyer.name} onPick={(slot) => onBook(lawyer, { ...slot, duration })} />}
          {onBook && <button type="button" className="law-book" disabled={!lawyer.isAvailable} onClick={() => onBook(lawyer)}>{t(lawyer.isAvailable ? 'lawyerCatalog.pickTime' : 'lawyers.unavailable')}</button>}
        </aside>
      </article>
    </SwipeRow>
  );
};

export default LawyerRow;
