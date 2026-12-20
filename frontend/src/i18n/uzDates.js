import { toLatin } from '../utils/uzLatin';

// Браузер не знает узбекских месяцев и «завтра» для uz, uz-UZ и uz-Latn («M12 22», «tomorrow»), а для uz-Cyrl знает.
// Поэтому любую узбекскую дату берём кириллицей и при латинском интерфейсе переводим в латиницу — одно место на все экраны.
const isUz = (l) => typeof l === 'string' && /^uz(?:-UZ|-Latn|-Cyrl)?$/i.test(l);
// Язык не назван — берём язык приложения, а не телефона: иначе в русском интерфейсе «1,800,000».
const named = (l) => l ?? ({ ru: 'ru-RU', en: 'en-US' }[document.documentElement.lang] || 'uz');
const fix = (l) => (isUz(l) ? 'uz-Cyrl' : l);
const out = (l, text) => (isUz(l) && typeof text === 'string' && document.documentElement.lang === 'uz-Latn' ? toLatin(text) : text);

['toLocaleDateString', 'toLocaleTimeString', 'toLocaleString'].forEach((name) => {
  const real = Date.prototype[name];
  // eslint-disable-next-line no-extend-native
  Date.prototype[name] = function uzDate(l, o) { return out(named(l), real.call(this, fix(named(l)), o)); };
});

['DateTimeFormat', 'RelativeTimeFormat'].forEach((name) => {
  const Real = Intl[name];
  // функция, а не класс: Intl.DateTimeFormat() зовут и без new
  function Uz(l, o) {
    const f = new Real(fix(l), o);
    const format = f.format.bind(f);
    Object.defineProperty(f, 'format', { value: (...a) => out(l, format(...a)) });
    return f;
  }
  Uz.prototype = Real.prototype;
  Uz.supportedLocalesOf = Real.supportedLocalesOf.bind(Real);
  Intl[name] = Uz;
});

// Разрядов для uz в Chrome тоже нет («300,000»): узбекские суммы пишутся как русские, «300 000».
const num = (l) => (isUz(l) ? 'ru-RU' : l);
const realNumber = Number.prototype.toLocaleString;
// eslint-disable-next-line no-extend-native
Number.prototype.toLocaleString = function uzNumber(l, o) { return realNumber.call(this, num(named(l)), o); };
