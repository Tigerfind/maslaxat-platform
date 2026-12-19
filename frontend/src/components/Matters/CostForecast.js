import React from 'react';
import { useQuery } from 'react-query';
import matterService from '../../services/matterService';
import { useTranslation } from '../../i18n';
import { card } from '../Client/caseUi';
import { matterFormat, text2 } from './matterUi';

/** «Во что обойдётся дело»: часы × реальные ставки и то, что человек уже тратил раньше. */
const CostForecast = ({ caseId, version }) => {
  const { t, language } = useTranslation();
  const { data } = useQuery(['cost-forecast', caseId, version], () => matterService.forecast({ caseId }));
  const plan = data?.forecast;
  if (!plan) return null;
  const f = matterFormat(t, language);
  const { before } = data;

  return (
    <section style={{ ...card, padding: 'clamp(18px, 3vw, 26px)', marginBottom: 16 }}>
      <h2 style={{ margin: '0 0 12px', fontSize: 18, fontWeight: 500, color: 'var(--text)' }}>{t('matters.costTitle')}</h2>
      <p style={{ margin: 0, fontSize: 22, lineHeight: 1.35, fontVariantNumeric: 'tabular-nums', color: 'var(--text)' }}>
        {plan.moneyTo ? t('matters.sumRange', { range: f.range(f.number(plan.moneyFrom), f.number(plan.moneyTo)) }) : t('matters.hoursRange', { range: f.range(plan.hoursFrom, plan.hoursTo) })}
      </p>
      <p style={{ ...text2, marginTop: 4 }}>
        {t('matters.hoursRange', { range: f.range(plan.hoursFrom, plan.hoursTo) })}
        {plan.rateTo && ` · ${t('matters.rateRange', { range: f.range(f.number(plan.rateFrom), f.number(plan.rateTo)) })}`}
      </p>
      {plan.stages.length > 0 && (
        <ul style={{ listStyle: 'none', margin: '16px 0 0', padding: 0 }}>
          {plan.stages.map((s, i) => (
            <li key={s.name + i} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '9px 0', borderTop: '1px solid var(--border)', fontSize: 15, color: 'var(--text)' }}>
              <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>{s.name}</span>
              <span style={{ whiteSpace: 'nowrap', color: 'var(--text2)' }}>{t('matters.h', { n: f.range(s.hoursFrom, s.hoursTo) })}</span>
            </li>
          ))}
        </ul>
      )}
      <p style={{ ...text2, marginTop: 12 }}>{plan.why} {plan.basis === 'similar' ? t('matters.basisSimilar', { n: plan.similar }) : t('matters.basisAi')}</p>
      {before.matters > 0 && <p style={{ ...text2, marginTop: 10, color: 'var(--text)' }}>{t('matters.before', { n: before.matters, time: f.time(before.minutes), sum: f.money(before.paid) })}</p>}
    </section>
  );
};

export default CostForecast;
