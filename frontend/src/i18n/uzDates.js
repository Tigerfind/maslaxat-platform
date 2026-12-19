import { toLatin } from '../utils/uzLatin';

// Браузер не знает узбекских месяцев и «завтра» для uz, uz-UZ и uz-Latn («M12 22», «tomorrow»), а для uz-Cyrl знает.
// Поэтому любую узбекскую дату берём кириллицей и при латинском интерфейсе переводим в латиницу — одно место на все экраны.
const isUz = (l) => typeof l === 'string' && /^uz(?:-UZ|-Latn|-Cyrl)?$/i.test(l);
const fix = (l) => (isUz(l) ? 'uz-Cyrl' : l);
const out = (l, text) => (isUz(l) && typeof text === 'string' && document.documentElement.lang === 'uz-Latn' ? toLatin(text) : text);

['toLocaleDateString', 'toLocaleTimeString', 'toLocaleString'].forEach((name) => {
  const real = Date.prototype[name];
  // eslint-disable-next-line no-extend-native
  Date.prototype[name] = function uzDate(l, o) { return out(l, real.call(this, fix(l), o)); };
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
