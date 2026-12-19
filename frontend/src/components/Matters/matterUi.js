import { formatMoneyInput, localeForLanguage } from '../../utils/consultationLocale';

export const text2 = { margin: 0, fontSize: 14, lineHeight: 1.6, color: 'var(--text2)', overflowWrap: 'anywhere' };
export const field = {
  width: '100%', boxSizing: 'border-box', minHeight: 46, padding: '10px 14px', fontFamily: 'inherit', fontSize: 16, lineHeight: 1.5,
  color: 'var(--text)', background: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)',
};
export const linkBtn = { minHeight: 44, padding: 0, border: 'none', background: 'none', fontFamily: 'inherit', fontSize: 14, color: 'var(--accent-dark)', cursor: 'pointer' };

export const INVOICE_COLOR = { sent: 'var(--warning)', disputed: 'var(--error)', paid: 'var(--success)', cancelled: 'var(--text3)' };

/** Подписи, которым нужен язык: деньги, часы, даты. */
export const matterFormat = (t, language) => {
  const date = (value, options) => new Intl.DateTimeFormat(localeForLanguage(language), options).format(new Date(value));
  return {
    money: (sum) => `${formatMoneyInput(sum, language)} ${t('matters.sum')}`,
    number: (sum) => formatMoneyInput(sum, language),
    time: (minutes) => {
      const h = Math.floor(minutes / 60);
      const m = minutes % 60;
      return [h > 0 && t('matters.h', { n: h }), (m > 0 || !h) && t('matters.m', { n: m })].filter(Boolean).join(' ');
    },
    range: (from, to) => (from === to ? `${to}` : `${from}–${to}`),
    day: (value) => date(value, { day: 'numeric', month: 'short' }),
    fullDay: (value) => date(value, { day: 'numeric', month: 'long', year: 'numeric' }),
    month: (value) => date(value, { month: 'long', year: 'numeric' }).replace(/\s*г\.$/, ''),
  };
};

export const errorText = (err, t) => err.response?.data?.error || t('matters.error');
