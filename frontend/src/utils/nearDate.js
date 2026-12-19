import { uzLocale } from './uzLatin';
// «Завтра, 15:00» вместо полной даты: рядом с сегодняшним днём слово понятнее числа
const LOCALE = { ru: 'ru', get uz() { return uzLocale(); }, en: 'en' };
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export const nearDate = (value, language = 'ru', now = new Date()) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const locale = LOCALE[language] || 'ru';
  const days = Math.round((dayStart(date) - dayStart(now)) / 86400000);
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (Math.abs(days) <= 1) {
    const word = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(days, 'day');
    return `${word[0].toUpperCase()}${word.slice(1)}, ${time}`;
  }
  const sameYear = date.getFullYear() === now.getFullYear();
  return `${date.toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) })}, ${time}`;
};

// «через 3 дня», «2 дня назад», «сегодня»
export const daysAway = (value, language = 'ru', now = new Date()) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.RelativeTimeFormat(LOCALE[language] || 'ru', { numeric: 'auto' }).format(Math.round((dayStart(date) - dayStart(now)) / 86400000), 'day');
};
