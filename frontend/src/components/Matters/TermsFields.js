import React from 'react';
import { field, matterFormat, text2 } from './matterUi';
import { parseMoneyInput } from '../../utils/consultationLocale';
import { useTranslation } from '../../i18n';

export const Field = ({ label, children, basis = '100%' }) => (
  <label style={{ display: 'block', flex: `1 1 ${basis}`, minWidth: 0 }}>
    <span style={{ display: 'block', marginBottom: 6, fontSize: 14, fontWeight: 500, color: 'var(--text)' }}>{label}</span>{children}
  </label>
);

/** Условия работы по часам: одни поля для предложения после консультации и для приглашения по ссылке. */
const TermsFields = ({ form, set }) => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  return <>
    <Field label={t('matters.caseTitle')}><input style={field} value={form.title} onChange={(e) => set({ title: e.target.value })} minLength={3} maxLength={200} required /></Field>
    <Field label={t('matters.scopeLabel')}><textarea style={{ ...field, resize: 'vertical' }} rows={3} maxLength={3000} value={form.scope} onChange={(e) => set({ scope: e.target.value })} placeholder={t('matters.scopeHint')} /></Field>
    <Field label={t('matters.rateLabel')} basis="180px"><input style={field} inputMode="numeric" value={f.number(form.rate)} onChange={(e) => set({ rate: parseMoneyInput(e.target.value) })} required /></Field>
    <Field label={t('matters.hoursFrom')} basis="110px"><input style={field} type="number" min={1} max={Number(form.hoursTo) || 200} value={form.hoursFrom} onChange={(e) => set({ hoursFrom: e.target.value })} required /></Field>
    <Field label={t('matters.hoursTo')} basis="110px"><input style={field} type="number" min={1} max={200} value={form.hoursTo} onChange={(e) => set({ hoursTo: e.target.value })} required /></Field>
  </>;
};

export const TermsTotal = ({ form }) => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  return <p style={{ ...text2, color: 'var(--text)' }}>{t('matters.clientSees', { range: f.range(f.number(form.hoursFrom * form.rate), f.number(form.hoursTo * form.rate)), n: form.hoursTo })}</p>;
};

export default TermsFields;
