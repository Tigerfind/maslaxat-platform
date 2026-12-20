import { useEffect } from 'react';

/** Публичная страница принимает вид кабинета: клиент — «Нить» (светлая), юрист — «Пульт» (тёмный).
 *  Ставит на <html> те же атрибуты, что GlassShell, и возвращает прежние при уходе со страницы. */
export default function useCabinetLook(lawyer = false) {
  useEffect(() => {
    const el = document.documentElement;
    const wasOut = !localStorage.getItem('token');
    const prev = [el.getAttribute('data-role'), el.getAttribute('data-theme')];
    el.setAttribute('data-role', lawyer ? 'lawyer' : 'client');
    el.setAttribute('data-theme', lawyer ? 'dark' : 'light');
    return () => {
      if (wasOut && localStorage.getItem('token')) return; // вошёл на этой странице: дальше кабинет той же темы, без светлой вспышки
      ['data-role', 'data-theme'].forEach((name, i) => (prev[i] ? el.setAttribute(name, prev[i]) : el.removeAttribute(name)));
    };
  }, [lawyer]);
}
