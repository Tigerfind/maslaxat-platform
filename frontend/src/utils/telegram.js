import { closeTop } from './native';

// Сайт, открытый внутри Telegram (мини-приложение). В обычном браузере всё это молчит.
const KEY = 'tg-init-data';
const SCRIPT = 'https://telegram.org/js/telegram-web-app.js';

/** Подписанная Telegram строка: кто открыл приложение. Проверяет её сервер. */
export const initData = () => { try { return sessionStorage.getItem(KEY); } catch { return null; } };
export const isTelegram = () => Boolean(initData());
const app = () => window.Telegram?.WebApp;

let loaded = Promise.resolve();
/** Дождаться скрипта Telegram: он читает адрес страницы, поэтому до него с неё не уходим. Не грузится 4 секунды — открываемся без него. */
export const telegramReady = () => Promise.race([loaded, new Promise((resolve) => { setTimeout(resolve, 4000); })]);

/** Один раз при запуске, до первого экрана. */
export const startTelegram = () => {
  const given = new URLSearchParams(window.location.hash.slice(1)).get('tgWebAppData');
  if (given) { try { sessionStorage.setItem(KEY, given); } catch { /* память закрыта: человек войдёт сам */ } }
  if (!isTelegram()) return;
  loaded = new Promise((resolve) => {
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.onload = resolve;
    s.onerror = resolve;
    document.head.appendChild(s);
  }).then(() => {
    if (!app()) return;
    app().ready();
    app().expand();
    if (app().isVersionAtLeast('7.7')) app().disableVerticalSwipes(); // у нас свои листы, которые тянут вниз
    const paint = () => {
      const color = getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim();
      if (!/^#[0-9a-f]{6}$/i.test(color) || !app().isVersionAtLeast('6.9')) return;
      app().setHeaderColor(color);
      app().setBackgroundColor(color);
    };
    new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-role'] });
    paint();
    app().BackButton.onClick(() => { if (!closeTop()) window.history.back(); });
  });
};

/** Стрелка «назад» в шапке Telegram: есть, пока есть куда возвращаться. */
export const showBack = (on) => { loaded.then(() => app()?.BackButton[on ? 'show' : 'hide']()); };
