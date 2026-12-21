import React, { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import './ownerPulse.css';

const PERIODS = [7, 30, 90];
const WAIT = [
  ['lawyers', '/admin/lawyers'],
  ['support', '/admin/support'],
  ['stale', '/admin/consultations'],
  ['refunds', '/admin/finance'],
  ['withdrawals', '/admin/finance'],
  ['disputes', '/admin/finance'],
];
const STEPS = ['asked', 'dossier', 'booked', 'paid', 'matter'];
const MIN_BASE = 10; // меньше — процент врёт, показываем только числа

/** Сводка владельца сверху админки: что ждёт его рук и как люди идут от вопроса ИИ к делу. Только числа. */
export default function OwnerPulse() {
  const { t } = useTranslation();
  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    setFailed(false);
    api.get('/admin/dashboard/kpi', { params: { days } })
      .then((res) => { if (live) setData(res.data); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [days]);

  const age = (at) => {
    const min = Math.max(1, Math.round((Date.now() - new Date(at).getTime()) / 60000));
    if (min < 60) return t('adminKpi.ageMin', { n: min });
    if (min < 48 * 60) return t('adminKpi.ageH', { n: Math.round(min / 60) });
    return t('adminKpi.ageD', { n: Math.round(min / 1440) });
  };
  const fmtMin = (m) => (m < 60 ? t('adminKpi.ageMin', { n: m }) : m < 48 * 60 ? t('adminKpi.ageH', { n: Math.round(m / 60) }) : t('adminKpi.ageD', { n: Math.round(m / 1440) }));

  const waiting = data ? WAIT.filter(([k]) => data.attention[k]?.count > 0) : [];
  const subs = data?.subscriptions || [];

  return (
    <section className="pulse" aria-labelledby="pulse-title">
      <header className="pulse-head">
        <h2 id="pulse-title">{t('adminKpi.title')}</h2>
        <div role="tablist" aria-label={t('adminKpi.period')} className="pulse-tabs">
          {PERIODS.map((d) => (
            <button key={d} type="button" role="tab" aria-selected={days === d} onClick={() => setDays(d)}>{t(`adminKpi.p${d}`)}</button>
          ))}
        </div>
      </header>

      {failed && <p className="pulse-muted" role="alert">{t('adminKpi.failed')}</p>}
      {!data && !failed && <p className="pulse-muted">{t('adminKpi.loading')}</p>}

      {data && <>
        <h3>{t('adminKpi.waitTitle')}</h3>
        {waiting.length === 0 ? <p className="pulse-muted">{t('adminKpi.allClear')}</p> : (
          <ul className="pulse-wait">
            {waiting.map(([k, to]) => (
              <li key={k}>
                <RouterLink to={to}>
                  <b>{data.attention[k].count}</b>
                  <span>{t(`adminKpi.a_${k}`)}</span>
                  <small>{t('adminKpi.oldest', { age: age(data.attention[k].oldest) })}</small>
                </RouterLink>
              </li>
            ))}
          </ul>
        )}

        <h3>{t('adminKpi.pathTitle')}</h3>
        <ol className="pulse-path">
          {STEPS.map((s, i) => {
            const n = data.funnel[s];
            const base = i > 0 ? data.funnel[STEPS[i - 1]] : 0;
            return (
              <li key={s}>
                <b>{n}</b>
                <span>{t(`adminKpi.s_${s}`)}</span>
                {i > 0 && base >= MIN_BASE && <small>{Math.round((n / base) * 100)}%</small>}
              </li>
            );
          })}
        </ol>
        <p className="pulse-muted">{t('adminKpi.pathNote', { n: MIN_BASE })}</p>

        <dl className="pulse-facts">
          <div><dt>{t('adminKpi.questions')}</dt><dd>{data.questions}</dd></div>
          <div><dt>{t('adminKpi.response')}</dt><dd>{data.response.medianMinutes == null ? t('adminKpi.none') : t('adminKpi.responseVal', { t: fmtMin(data.response.medianMinutes), n: data.response.count })}</dd></div>
          <div><dt>{t('adminKpi.subsTitle')}</dt><dd>{subs.length === 0 ? t('adminKpi.none') : subs.map((r) => `${t(`adminKpi.plan_${r.plan}`)} ${t(`adminKpi.src_${r.source}`)}: ${r.count}`).join(' · ')}</dd></div>
        </dl>
      </>}
    </section>
  );
}
