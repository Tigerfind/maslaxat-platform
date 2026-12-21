import React from 'react';
import ReactDOM from 'react-dom/client';
import * as Sentry from '@sentry/react';
import './index.css';
import './styles/glass.css';
import './components/GlassKit/phone.css';
import './i18n/uzDates';
import App from './App';
import { startNative } from './utils/native';
import { startTelegram } from './utils/telegram';
import { startHaptics } from './utils/haptics';
import { storedDark } from './components/GlassKit/GlassShell';
import { startSheetPull } from './utils/sheetPull';
import { startBackCloses } from './utils/backCloses';

if (import.meta.env.VITE_SENTRY_DSN) {
  Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN,
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
    release: import.meta.env.VITE_SENTRY_RELEASE,
    tracesSampleRate: 0,
    maxBreadcrumbs: 0,
    sendDefaultPii: false,
    beforeBreadcrumb: () => null,
    beforeSend(event) {
      delete event.request;
      delete event.breadcrumbs;
      delete event.extra;
      delete event.user;
      delete event.transaction;
      event.contexts = event.contexts?.react ? { react: event.contexts.react } : undefined;
      if (event.exception?.values) {
        event.exception.values = event.exception.values.map((value) => ({
          type: value.type,
          stacktrace: value.stacktrace,
          mechanism: value.mechanism ? { handled: value.mechanism.handled } : undefined,
        }));
      }
      return event;
    },
    beforeSendTransaction: () => null,
  });
}

// Suppress benign ResizeObserver loop error (known browser/MUI issue)
const origError = window.onerror;
window.onerror = (message, ...args) => {
  if (typeof message === 'string' && message.includes('ResizeObserver loop')) {
    return true;
  }
  return origError ? origError(message, ...args) : false;
};

// Выложили новую версию, а вкладка открыта со старой: нужной части страницы на сервере уже нет. Перечитываем, но не по кругу
window.addEventListener('vite:preloadError', (event) => {
  if (Date.now() - Number(sessionStorage.getItem('reloaded-at')) < 60000) return;
  sessionStorage.setItem('reloaded-at', Date.now());
  event.preventDefault();
  window.location.reload();
});

// Экран вне кабинета (чат или звонок по нажатию на уведомление) сразу в теме человека, а не светлый до первого захода в кабинет
if (['client', 'lawyer'].includes(localStorage.getItem('role')) && localStorage.getItem('token')) {
  document.documentElement.setAttribute('data-role', localStorage.getItem('role'));
  document.documentElement.setAttribute('data-theme', storedDark() ? 'dark' : 'light');
}

const root = ReactDOM.createRoot(document.getElementById('root'));
startTelegram();
startNative();
startHaptics();
startSheetPull();
startBackCloses();
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
