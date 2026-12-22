import api from '../services/api';
import { notificationTarget } from './notificationTarget';
import { isNative } from './native';

// Телефон звонит, даже когда приложение закрыто: экран звонка рисует сам телефон (app-shell, PhoneCall), а страница только
// сообщает серверу, куда звонить, и подхватывает разговор после «Ответить». В браузере всё это молчит.
const plugins = () => window.Capacitor?.Plugins || {};
let mine = {}; // kind → token этого телефона
let login = '';

/** Звонковый токен iPhone: с него ответили — его экран уже закрыт, снимать звонок на нём не нужно. */
export const thisPhone = () => mine.ios_voip;
/** Этот телефон умеет звонить сам, когда приложение свёрнуто */
export const phoneRings = () => Boolean(mine.ios_voip || mine.android);
export const finishPhoneCall = (id) => (isNative() ? plugins().PhoneCall?.finish({ id })?.catch(() => {}) : undefined);

/** onAnswer(id) — ответили на экране телефона, onRinging(id) — iPhone уже показал свой экран, onOpen(path) — нажали на уведомление. Вернёт, как отписаться. */
export const startPhone = (authToken, { onAnswer, onRinging, onOpen }) => {
  const { PhoneCall, PushNotifications } = plugins();
  if (!isNative() || !PhoneCall || !PushNotifications) return () => {};
  login = authToken;
  const platform = window.Capacitor.getPlatform();
  const take = () => PhoneCall.take().then(({ id }) => { if (id) onAnswer(id); }).catch(() => {});
  const handles = [];
  const on = (plugin, event, fn) => handles.push(plugin.addListener(event, fn));
  let stopped = false;
  on(PhoneCall, 'answered', take);
  on(PhoneCall, 'ringing', ({ id }) => onRinging(id));
  // нажали на уведомление: экран — по адресу из пуша, иначе по виду уведомления, как в колокольчике
  on(PushNotifications, 'pushNotificationActionPerformed', ({ notification }) => {
    const { url, type, meta } = notification?.data || {};
    if (/^\/(?!\/)/.test(url || '')) return onOpen(url);
    let metadata = {};
    try { metadata = JSON.parse(meta || '{}'); } catch { /* старый сервер без meta */ }
    const [path, options] = type ? notificationTarget({ type, metadata }, localStorage.getItem('role')) : [];
    if (path) onOpen(path, options);
  });
  (async () => {
    // Сначала узнаём свой токен, потом говорим «ответили»: иначе сервер пришлёт отмену и на этот телефон, и он звякнет посреди разговора
    const { push, voipToken } = await PhoneCall.setup({ api: api.defaults.baseURL, lang: (localStorage.getItem('language') || '').replace('uzl', 'uz-Latn') });
    if (stopped) return;
    if (voipToken) mine.ios_voip = voipToken;
    take();
    const { data } = await api.get('/push/vapid-public-key');
    if (stopped || !push || !data.phones?.[platform]) return; // ключей нет — разрешения не спрашиваем
    const save = (kind, token) => { if (stopped) return; mine[kind] = token; api.post('/push/device', { kind, token, lang: localStorage.getItem('language') || (/^uz/i.test(navigator.language || '') ? 'uzl' : 'ru') }).catch(() => {}); };
    on(PhoneCall, 'voipToken', ({ token }) => save('ios_voip', token));
    on(PushNotifications, 'registration', ({ value }) => save(platform, value)); // слушатели — до register(), иначе ответ потеряется
    on(PushNotifications, 'registrationError', () => {});
    if (voipToken) save('ios_voip', voipToken);
    const { receive } = await PushNotifications.requestPermissions();
    if (receive === 'granted' && !stopped) await PushNotifications.register();
  })().catch(() => {});
  return () => { stopped = true; handles.forEach((h) => Promise.resolve(h).then((x) => x?.remove?.())); };
};

/** «Выйти»: токены этого телефона уходят вместе с выходом — сервер снимает звонки и закрывает вход одним запросом. */
export const takePhoneTokens = () => { const tokens = Object.values(mine); mine = {}; return tokens; };

/** Вышел из аккаунта — телефон больше не звонит этому человеку. Вход уже стёрт, поэтому помним его здесь. */
export const leavePhone = () => {
  const tokens = takePhoneTokens(), old = login;
  // shortcut: вышел без сети и сразу закрыл приложение — телефон звонит ещё до следующего входа; хранить старый вход на диске ради этого не стоит
  const send = () => api.delete('/push/device', { data: { tokens }, headers: { Authorization: `Bearer ${old}` } })
    .catch((err) => { if (!err.response) window.addEventListener('online', send, { once: true }); });
  if (tokens.length) send();
};
