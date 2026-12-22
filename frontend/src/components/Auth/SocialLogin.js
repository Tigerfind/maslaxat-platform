import React, { useEffect, useRef, useState } from 'react';
import { CircularProgress } from '@mui/material';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import { closeBrowser, isNative, openBrowser, publicOrigin } from '../../utils/native';
import { initData, isTelegram } from '../../utils/telegram';
import LegalNote from './LegalNote';
import { LEGAL_VERSION } from '../../constants/legal';

/*
  Соц-вход своими одинаковыми кнопками. Кнопка есть, только если провайдер включён на сервере.
  Скрипты провайдеров грузятся при показе, а не по клику: иначе Safari на телефоне не даст открыть окно входа.
*/

const scripts = {};
export const loadScript = (src) => {
  scripts[src] ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { delete scripts[src]; s.remove(); reject(new Error('SCRIPT')); };
    document.head.appendChild(s);
  });
  return scripts[src];
};

// Apple подписывает sha256 от строки этой вкладки, сама строка уходит только нашему серверу.
// Готовим заранее: считать её по клику нельзя, окно откроется слишком поздно
let nonce = null;
const newNonce = async () => {
  const raw = crypto.randomUUID() + crypto.randomUUID();
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  nonce = { raw, hash: [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('') };
};

// Приложение iPhone входит через Apple системным окном (плагин AppleLogin), без скрипта Apple
const nativeApple = () => isNative() && window.Capacitor?.getPlatform?.() === 'ios';

const LEGAL = { acceptedTerms: true, legalVersion: LEGAL_VERSION };

// Telegram пускает окно входа только со своего домена бота — поэтому origin и страница возврата берутся с сайта, а не из приложения
export const telegramAuthUrl = (botId, role) => {
  const site = publicOrigin();
  const back = `${site}/telegram-return.html${role === 'lawyer' ? '?role=lawyer' : ''}`;
  return `https://oauth.telegram.org/auth?bot_id=${encodeURIComponent(botId)}&origin=${encodeURIComponent(site)}&request_access=write&return_to=${encodeURIComponent(back)}`;
};

/** Ответ Telegram в адресе (#tgAuthResult=base64url JSON) → поля для /auth/telegram; null — ответа нет или человек отказался. Адрес очищает. */
export const takeTelegramReturn = () => {
  const match = window.location.hash.match(/tgAuthResult=([A-Za-z0-9\-_=]*)/);
  if (!match) return null;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  try {
    const raw = match[1].replace(/-/g, '+').replace(/_/g, '/');
    const user = JSON.parse(window.atob(raw + '='.repeat((4 - (raw.length % 4)) % 4)));
    return user?.id && user.hash ? user : null;
  } catch {
    return null;
  }
};

const CANCELLED = null; // человек сам закрыл окно: это не ошибка

// ready — скрипт уже на месте; open — открыть окно и вернуть [адрес, тело] для нашего сервера
/** Окно Google на сайте: accessToken; null — человек закрыл окно */
export const googleToken = (clientId) => new Promise((resolve, reject) => {
  window.google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: 'openid email profile',
    callback: (r) => {
      if (r.access_token) resolve(r.access_token);
      else if (r.error === 'access_denied') resolve(CANCELLED);
      else reject(new Error(r.error));
    },
    error_callback: (e) => (e.type === 'popup_closed' ? resolve(CANCELLED) : reject(new Error(e.type))),
  }).requestAccessToken();
});
export const GOOGLE_SRC = 'https://accounts.google.com/gsi/client';

// Приложение: Google не пускает вход во встроенном окне. Открываем страницу сайта /oauth/google-app в системном браузере,
// verifier остаётся здесь, туда уходит только его sha256; назад придёт одноразовый код ссылкой emaslaxat://login#gAppCode=…
const GOOGLE_VERIFIER = 'google-app-verifier';
const openGoogleApp = async () => {
  const verifier = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const challenge = [...new Uint8Array(sum)].map((b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(GOOGLE_VERIFIER, verifier);
  return new Promise((resolve, reject) => { openBrowser(`${publicOrigin()}/oauth/google-app#c=${challenge}`, () => resolve(CANCELLED)).catch(reject); });
};

/** Код Google из адреса после возврата в приложение → тело для /auth/google; null — кода нет. Адрес и verifier очищает. */
export const takeGoogleReturn = () => {
  const match = window.location.hash.match(/gAppCode=([\w-]+)/);
  if (!match) return null;
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search);
  const verifier = localStorage.getItem(GOOGLE_VERIFIER);
  localStorage.removeItem(GOOGLE_VERIFIER);
  return verifier ? { appCode: match[1], verifier } : null;
};

const PROVIDERS = {
  google: {
    src: GOOGLE_SRC,
    ready: () => isNative() || Boolean(window.google?.accounts?.oauth2),
    open: async ({ clientId }) => {
      if (isNative()) return openGoogleApp();
      const accessToken = await googleToken(clientId);
      return accessToken && ['/auth/google', { accessToken }];
    },
  },
  telegram: {
    src: 'https://telegram.org/js/telegram-widget.js?22',
    ready: () => isTelegram() || isNative() || Boolean(window.Telegram?.Login?.auth), // внутри Telegram окно не нужно: кто это, уже известно
    open: ({ botId }, role) => {
      if (isTelegram()) return Promise.resolve(['/auth/telegram', { initData: initData() }]);
      // Приложение: окно Telegram открывается в браузере телефона, ответ вернётся ссылкой emaslaxat://login#tgAuthResult=… (см. finishTelegramReturn)
      if (isNative()) return new Promise((resolve, reject) => { openBrowser(telegramAuthUrl(botId, role), () => resolve(CANCELLED)).catch(reject); });
      return new Promise((resolve) => {
        window.Telegram.Login.auth({ bot_id: botId, request_access: 'write' }, (user) => resolve(user ? ['/auth/telegram', user] : CANCELLED));
      });
    },
  },
  apple: {
    get src() { return nativeApple() ? null : 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js'; },
    prepare: newNonce,
    ready: () => Boolean((nativeApple() || window.AppleID?.auth) && nonce),
    open: ({ serviceId }) => {
      const used = nonce;
      nonce = null; // на каждую попытку своя строка
      newNonce();
      if (nativeApple()) {
        return window.Capacitor.Plugins.AppleLogin.signIn({ nonce: used.hash }).then(
          (r) => ['/auth/apple', { idToken: r.idToken, nonce: used.raw, user: { name: { firstName: r.givenName, lastName: r.familyName } } }],
          (e) => { if (e?.code === 'CANCELLED') return CANCELLED; throw Object.assign(new Error(e?.message), { key: 'login.social.appleFailed' }); }, // нет Аккаунта Apple и т.п.: «всплывающие окна» тут ни при чём
        );
      }
      window.AppleID.auth.init({ clientId: serviceId, scope: 'name email', redirectURI: 'https://emaslaxat.com/oauth/apple', nonce: used.hash, usePopup: true });
      return window.AppleID.auth.signIn().then(
        (r) => ['/auth/apple', { idToken: r.authorization.id_token, nonce: used.raw, user: r.user }],
        (e) => { if (/popup_closed|user_cancel/.test(e?.error)) return CANCELLED; throw new Error(e?.error); },
      );
    },
  },
};

const prepare = ({ src, ready, prepare: extra }) => (ready() ? Promise.resolve() : Promise.all([src && loadScript(src), extra?.()]));

/** Привязка Telegram внутри мини-приложения; вернёт обновлённого человека. На сайте привязывает бот (POST /telegram/link). */
export const linkTelegram = async (config) => {
  await prepare(PROVIDERS.telegram);
  const answer = await PROVIDERS.telegram.open(config);
  return answer ? (await api.post('/auth/telegram/link', answer[1])).data.user : null;
};

const MARKS = {
  google: <><path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.500-.2-2.200H12v4.200h5.900a5.100 5.100 0 0 1-2.200 3.300v2.800h3.600c2.100-1.900 3.300-4.800 3.300-8.100Z" /><path fill="#34A853" d="M12 23c3 0 5.500-1 7.300-2.700l-3.600-2.800c-1 .7-2.200 1.100-3.700 1.100-2.900 0-5.300-1.900-6.200-4.500H2.100v2.800A11 11 0 0 0 12 23Z" /><path fill="#FBBC05" d="M5.800 14.100a6.600 6.600 0 0 1 0-4.200V7.100H2.100a11 11 0 0 0 0 9.800l3.700-2.800Z" /><path fill="#EA4335" d="M12 5.400c1.600 0 3.100.6 4.200 1.600l3.200-3.200A11 11 0 0 0 2.100 7.100l3.700 2.800C6.700 7.300 9.100 5.400 12 5.400Z" /></>,
  telegram: <><circle cx="12" cy="12" r="11" fill="#2AABEE" /><path fill="#fff" d="m5.200 11.800 10.600-4.100c.5-.2.900.1.8.8l-1.800 8.500c-.1.600-.5.700-1 .5l-2.700-2-1.300 1.300c-.2.200-.300.300-.600.300l.2-2.800 5-4.500c.2-.2 0-.3-.3-.1l-6.200 3.900-2.700-.8c-.6-.2-.6-.6 0-1Z" /></>,
  apple: <path fill="currentColor" d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />,
  linkedin: <><path fill="#0A66C2" d="M4 2h16a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" /><path fill="#fff" d="M5.500 9.500h3V18h-3zM7 5.500A1.600 1.600 0 1 1 7 8.700a1.600 1.600 0 0 1 0-3.200ZM10.300 9.500h2.800v1.200c.5-.8 1.400-1.400 2.700-1.400 2.300 0 3 1.500 3 3.700v5h-3v-4.500c0-1.100-.3-1.800-1.200-1.800-1 0-1.400.7-1.400 1.800V18h-2.900z" /></>,
};

/** Что включено на сервере: undefined — ещё грузится, {} — узнать не удалось. */
export const useSocialConfig = () => {
  const [config, setConfig] = useState();
  useEffect(() => {
    let alive = true;
    api.get('/auth/social/config')
      .then(({ data }) => { if (alive) setConfig(data || {}); })
      .catch(() => { if (alive) setConfig({}); });
    return () => { alive = false; };
  }, []);
  return config;
};

/** Кнопки для роли. Внутри Telegram окна Google и Apple не открываются. В приложении Google нет, Apple — только на iPhone, своим окном (App Store 4.8); Telegram идёт через браузер телефона. */
// В приложении LinkedIn пока скрыт: на бою он отвечает invalid_client (22.12.2026), проверяющий магазина не должен попасть на ошибку. На сайте он есть.
export const socialButtons = (config, role) => (isTelegram() ? ['telegram'] : isNative() ? [...(nativeApple() ? ['apple'] : []), 'google', 'telegram'] : ['google', 'telegram', 'apple', 'linkedin'])
  .filter((name) => config?.[name]?.enabled && (name !== 'telegram' || config.telegram.botId));

/** onError получает готовый текст, '' — убрать прошлую ошибку. bare: без строки о согласии, её показывает сама страница. */
const SocialLogin = ({ config, onSuccess, onError, role = 'client', bare = false }) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState('');
  const sending = useRef(false);
  const names = socialButtons(config, role);
  const list = names.join();

  // Вернулись из окна Telegram или Google (приложение открылось ссылкой emaslaxat://login#…): закрываем браузер и входим
  // Приложение уже на /login: ссылка меняет только #… без перезагрузки, поэтому слушаем и hashchange
  useEffect(() => {
    const finish = () => {
      const tg = takeTelegramReturn();
      const google = !tg && takeGoogleReturn();
      if (!tg && !google) return;
      closeBrowser();
      sending.current = true;
      setBusy(tg ? 'telegram' : 'google');
      api.post(tg ? '/auth/telegram' : '/auth/google', { ...(tg || google), ...LEGAL, role })
        .then(({ data }) => onSuccess(data))
        .catch((e) => onError(e.response?.data?.error || t('login.loginError')))
        .finally(() => { sending.current = false; setBusy(''); });
    };
    finish();
    window.addEventListener('hashchange', finish);
    return () => window.removeEventListener('hashchange', finish);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- один раз при открытии страницы

  useEffect(() => {
    list.split(',').forEach((name) => { if (PROVIDERS[name]) prepare(PROVIDERS[name]).catch(() => {}); });
  }, [list]);

  const start = async (name) => {
    if (sending.current) return; // ответ провайдера уже у нашего сервера
    setBusy(name);
    onError('');
    try {
      if (name === 'linkedin') {
        sending.current = true;
        const { data } = await api.post('/auth/linkedin/start', { ...LEGAL, role });
        localStorage.setItem('linkedin-binding', data.binding); // предъявим, когда вернёмся; localStorage — возврат может прийти в новой вкладке (приложение LinkedIn на iPhone)
        // Приложение: LinkedIn — в браузере телефона, через страницу сайта, которая помнит, что вернуть надо в приложение (см. linkedin-app.html)
        if (isNative()) await openBrowser(`${publicOrigin()}/linkedin-app.html#go=${encodeURIComponent(data.authorizationUrl)}`, () => { sending.current = false; setBusy(''); });
        else window.location.assign(data.authorizationUrl);
        return;
      }
      const provider = PROVIDERS[name];
      if (!provider.ready()) await prepare(provider);
      const answer = await provider.open(config[name], role);
      if (!answer || sending.current) return;
      sending.current = true;
      setBusy(name);
      const { data } = await api.post(answer[0], { ...answer[1], ...LEGAL, role });
      onSuccess(data);
    } catch (e) {
      onError(e.response?.data?.error || t(e.response ? 'login.loginError' : e.key || 'login.social.windowFailed'));
    } finally {
      sending.current = false;
      setBusy((now) => (now === name ? '' : now)); // пока это окно висело, могли нажать другую кнопку
    }
  };

  if (config && !names.length) return null;
  return (
    <div className="login-social" aria-busy={!config}>
      {!config && <><span className="social-btn" /><span className="social-btn" /></>}
      {names.map((name) => (
        <button key={name} type="button" className="social-btn" aria-busy={busy === name} onClick={() => start(name)}>
          {busy === name ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">{MARKS[name]}</svg>}
          {t(`login.social.${name}`)}
        </button>
      ))}
      {isTelegram() && <p className="login-hint" style={{ textAlign: 'center' }}>{t('login.social.telegramHave')}</p>}
      {!bare && <LegalNote line="login.social.acceptLine" />}
    </div>
  );
};

export default SocialLogin;
