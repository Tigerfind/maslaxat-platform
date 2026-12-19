import React, { useState } from 'react';
import { useQuery } from 'react-query';
import { Link } from 'react-router-dom';
import matterService from '../../services/matterService';
import { niceMax } from '../UI/MonthBars';
import { matterFormat } from '../Matters/matterUi';
import { uzLocale } from '../../utils/uzLatin';
import { useTranslation } from '../../i18n';

const LOCALE = { ru: 'ru', get uz() { return uzLocale(); }, en: 'en' };
const dayOf = (key, language, opts) => new Date(`${key}T12:00:00`).toLocaleDateString(LOCALE[language] || 'ru', opts);

/**
 * Столбцы пульта: каждый столбец — кнопка, значение выбранного читается над графиком
 * (наведение, касание, Tab). parts — слои столбца снизу вверх: [{ value, tone }].
 */
const Bars = ({ items, label, readout, height = 132 }) => {
  const [picked, setPicked] = useState(null);
  const top = niceMax(Math.max(0, ...items.map((it) => Math.max(it.total, ...(it.side || [0])))));
  const active = picked ?? items.length - 1;
  return (
    <div role="group" aria-label={label}>
      <p className="practice-read" aria-live="polite">{readout(items[active])}</p>
      <div className="practice-bars" style={{ height }} onMouseLeave={() => setPicked(null)}>
        {items.map((it, i) => (
          <button key={it.key} type="button" aria-label={it.aria} aria-pressed={i === active} onMouseEnter={() => setPicked(i)} onFocus={() => setPicked(i)} onClick={() => setPicked(i)}>
            {it.parts.map((part, n) => <i key={n} className={part.tone} style={{ height: `${top ? (part.value / top) * 100 : 0}%` }} />)}
          </button>
        ))}
      </div>
      <div className="practice-axis" aria-hidden="true"><span>{items[0]?.tick}</span><span>{items[items.length - 1]?.tick}</span></div>
    </div>
  );
};

/** Четыре графика практики юриста: время, долг клиентов, клиенты, деньги. Данные считает сервер. */
const PracticeCharts = () => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const [span, setSpan] = useState(30);
  const { data, isLoading, isError, refetch } = useQuery(['practice', span], () => matterService.practice(span), { staleTime: 30000, keepPreviousData: true });

  if (isLoading) return <p className="console-empty">{t('common.loading')}</p>;
  if (isError || !data) return <p className="console-empty">{t('analytics.practiceError')} <button type="button" className="thread-action" onClick={() => refetch()}>{t('common.retry')}</button></p>;

  const { days, aging, clients, weeks } = data;
  const worked = days.reduce((sum, d) => sum + d.billed + d.off, 0);
  const off = days.reduce((sum, d) => sum + d.off, 0);
  const today = days[days.length - 1];
  const week = days.slice(-7).reduce((sum, d) => sum + d.billed + d.off, 0);
  const owed = aging.reduce((sum, b) => sum + b.sum, 0);
  const topClient = Math.max(1, ...clients.map((c) => c.billed));
  const anyMoney = weeks.some((w) => w.issued || w.paid);

  return (
    <>
      <section className="console-section">
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px 16px' }}>
          <h2 className="console-h">{t('analytics.timeTitle')}</h2>
          <div className="console-tabs" role="tablist" aria-label={t('analytics.timeTitle')}>
            {[7, 30, 90].map((n) => <button key={n} type="button" role="tab" className="console-tab" aria-selected={span === n} onClick={() => setSpan(n)}>{t('analytics.spanDays', { n })}</button>)}
          </div>
        </div>
        <p className="console-foot" style={{ margin: '0 0 12px' }}>
          {t('analytics.timeNow', { today: f.time(today.billed + today.off), week: f.time(week) })}
        </p>
        {worked ? (
          <>
            <Bars
              label={t('analytics.timeTitle')}
              items={days.map((d) => ({
                key: d.date, total: d.billed + d.off, tick: dayOf(d.date, language, { day: 'numeric', month: 'short' }),
                aria: `${dayOf(d.date, language, { day: 'numeric', month: 'long' })}: ${f.time(d.billed + d.off)}`,
                parts: [{ value: d.billed, tone: 'lead' }, { value: d.off, tone: 'mute' }],
              }))}
              readout={(it) => {
                const d = days.find((x) => x.date === it.key);
                return <><b>{f.time(d.billed + d.off)}</b> {dayOf(d.date, language, { weekday: 'short', day: 'numeric', month: 'long' })}{d.off ? ` · ${t('analytics.timeOff', { time: f.time(d.off) })}` : ''}</>;
              }}
            />
            <p className="practice-legend"><span className="lead">{t('analytics.legendBilled')}</span><span className="mute">{t('analytics.legendOff')}</span>{off > 0 && <em>{t('analytics.timeOffShare', { pct: Math.round((off / worked) * 100) })}</em>}</p>
          </>
        ) : <p className="console-empty">{t('analytics.timeEmpty')} <Link to="/lawyer/matters">{t('matters.dialOpen')}</Link></p>}
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', columnGap: 40 }}>
        <section className="console-section">
          <h2 className="console-h">{t('analytics.agingTitle')}</h2>
          {owed ? (
            <>
              <p className="practice-read"><b>{f.money(owed)}</b> {t('analytics.agingTotal')}</p>
              <div className="practice-split" role="img" aria-label={aging.map((b) => `${t(`analytics.aging_${b.key}`)}: ${f.money(b.sum)}`).join(', ')}>
                {aging.filter((b) => b.sum).map((b) => <i key={b.key} className={b.key} style={{ flexGrow: b.sum }} />)}
              </div>
              {aging.map((b) => (
                <div key={b.key} className={`practice-row ${b.key}`}>
                  <span>{t(`analytics.aging_${b.key}`)}</span>
                  <b>{b.sum ? f.money(b.sum) : '—'}</b>
                  <small>{b.count ? t('analytics.agingCount', { n: b.count }) : ''}</small>
                </div>
              ))}
              <p className="console-foot"><Link to="/lawyer/clients">{t('analytics.agingGo')}</Link></p>
            </>
          ) : <p className="console-empty">{t('analytics.agingEmpty')}</p>}
        </section>

        <section className="console-section">
          <h2 className="console-h">{t('analytics.clientsTitle')}</h2>
          {clients.length ? clients.map((c) => (
            <Link key={c.id} to={`/lawyer/clients/${c.id}`} className="console-scale" style={{ textDecoration: 'none', color: 'inherit', paddingLeft: 0, paddingRight: 0 }}>
              <span style={{ color: 'var(--text)' }}>{c.name} <small style={{ color: 'var(--text3)' }}>· {f.time(c.minutes)}</small></span>
              <b>{c.billed ? f.money(c.billed) : t('analytics.clientsNoBill')}</b>
              <span className="console-meter"><i style={{ width: `${Math.round((c.billed / topClient) * 100)}%` }} /></span>
            </Link>
          )) : <p className="console-empty">{t('analytics.clientsEmpty')}</p>}
        </section>
      </div>

      <section className="console-section">
        <h2 className="console-h">{t('analytics.moneyTitle')}</h2>
        {anyMoney ? (
          <>
            <Bars
              label={t('analytics.moneyTitle')}
              items={weeks.map((w) => ({
                key: w.week, total: w.issued, side: [w.paid], tick: dayOf(w.week, language, { day: 'numeric', month: 'short' }),
                aria: `${t('analytics.weekOf', { date: dayOf(w.week, language, { day: 'numeric', month: 'long' }) })}: ${f.money(w.issued)} / ${f.money(w.paid)}`,
                parts: [{ value: w.issued, tone: 'mute pair' }, { value: w.paid, tone: 'lead pair' }],
              }))}
              readout={(it) => {
                const w = weeks.find((x) => x.week === it.key);
                return <><b>{f.money(w.paid)}</b> {t('analytics.moneyRead', { issued: f.money(w.issued), date: dayOf(w.week, language, { day: 'numeric', month: 'long' }) })}</>;
              }}
            />
            <p className="practice-legend"><span className="mute">{t('analytics.legendIssued')}</span><span className="lead">{t('analytics.legendPaid')}</span></p>
          </>
        ) : <p className="console-empty">{t('analytics.moneyEmpty')}</p>}
      </section>
    </>
  );
};

export default PracticeCharts;
