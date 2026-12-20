import React, { useEffect, useRef, useState } from 'react';
import { CircularProgress } from '@mui/material';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import { isNative } from '../../utils/native';
import { initData, isTelegram } from '../../utils/telegram';
import LegalNote from './LegalNote';
import { LEGAL_VERSION } from '../../constants/legal';

/*
  Соц-вход своими одинаковыми кнопками. Кнопка есть, только если провайдер включён на сервере.
  Скрипты провайдеров грузятся при показе, а не по клику: иначе Safari на телефоне не даст открыть окно входа.
*/

const scripts = {};
const loadScript = (src) => {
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

const LEGAL = { acceptedTerms: true, legalVersion: LEGAL_VERSION };
const CANCELLED = null; // человек сам закрыл окно: это не ошибка

// ready — скрипт уже на месте; open — открыть окно и вернуть [адрес, тело] для нашего сервера
const PROVIDERS = {
  google: {
    src: 'https://accounts.google.com/gsi/client',
    ready: () => Boolean(window.google?.accounts?.oauth2),
    open: ({ clientId }) => new Promise((resolve, reject) => {
      window.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'openid email profile',
        callback: (r) => {
          if (r.access_token) resolve(['/auth/google', { accessToken: r.access_token }]);
          else if (r.error === 'access_denied') resolve(CANCELLED);
          else reject(new Error(r.error));
        },
        error_callback: (e) => (e.type === 'popup_closed' ? resolve(CANCELLED) : reject(new Error(e.type))),
      }).requestAccessToken();
    }),
  },
  telegram: {
    src: 'https://telegram.org/js/telegram-widget.js?22',
    ready: () => isTelegram() || Boolean(window.Telegram?.Login?.auth), // внутри Telegram окно не нужно: кто это, уже известно
    open: ({ botId }) => (isTelegram() ? Promise.resolve(['/auth/telegram', { initData: initData() }]) : new Promise((resolve) => {
      window.Telegram.Login.auth({ bot_id: botId, request_access: 'write' }, (user) => resolve(user ? ['/auth/telegram', user] : CANCELLED));
    })),
  },
  apple: {
    src: 'https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js',
    prepare: newNonce,
    ready: () => Boolean(window.AppleID?.auth && nonce),
    open: ({ serviceId }) => {
      const used = nonce;
      nonce = null; // на каждую попытку своя строка
      newNonce();
      window.AppleID.auth.init({ clientId: serviceId, scope: 'name email', redirectURI: 'https://emaslaxat.com/oauth/apple', nonce: used.hash, usePopup: true });
      return window.AppleID.auth.signIn().then(
        (r) => ['/auth/apple', { idToken: r.authorization.id_token, nonce: used.raw, user: r.user }],
        (e) => { if (/popup_closed|user_cancel/.test(e?.error)) return CANCELLED; throw new Error(e?.error); },
      );
    },
  },
};

const prepare = ({ src, ready, prepare: extra }) => (ready() ? Promise.resolve() : Promise.all([loadScript(src), extra?.()]));

/** Привязка Telegram в настройках: warm — заранее, чтобы по нажатию окно открылось сразу; вернёт обновлённого человека или null, если окно закрыли. */
export const warmTelegram = () => prepare(PROVIDERS.telegram).catch(() => {});
export const linkTelegram = async (config) => {
  await prepare(PROVIDERS.telegram);
  const answer = await PROVIDERS.telegram.open(config);
  return answer ? (await api.post('/auth/telegram/link', answer[1])).data.user : null;
};

const MARKS = {
  google: <><path fill="#4285F4" d="M22.6 12.2c0-.8-.1-1.500-.2-2.200H12v4.200h5.900a5.100 5.100 0 0 1-2.200 3.300v2.800h3.600c2.100-1.900 3.300-4.800 3.300-8.100Z" /><path fill="#34A853" d="M12 23c3 0 5.500-1 7.300-2.700l-3.600-2.800c-1 .7-2.200 1.100-3.700 1.100-2.900 0-5.300-1.900-6.200-4.500H2.100v2.800A11 11 0 0 0 12 23Z" /><path fill="#FBBC05" d="M5.800 14.100a6.600 6.600 0 0 1 0-4.200V7.100H2.100a11 11 0 0 0 0 9.800l3.700-2.800Z" /><path fill="#EA4335" d="M12 5.400c1.600 0 3.100.6 4.200 1.600l3.200-3.200A11 11 0 0 0 2.100 7.100l3.700 2.800C6.700 7.300 9.100 5.400 12 5.400Z" /></>,
  telegram: <><circle cx="12" cy="12" r="11" fill="#2AABEE" /><path fill="#fff" d="m5.200 11.800 10.600-4.100c.5-.2.900.1.8.8l-1.800 8.500c-.1.600-.5.700-1 .5l-2.700-2-1.300 1.300c-.2.200-.300.300-.600.300l.2-2.800 5-4.500c.2-.2 0-.3-.3-.1l-6.200 3.900-2.700-.8c-.6-.2-.6-.6 0-1Z" /></>,
  apple: <path fill="currentColor" d="M17.050 12.540c-.030-2.890 2.360-4.270 2.470-4.340-1.350-1.970-3.440-2.240-4.190-2.270-1.780-.180-3.480 1.050-4.380 1.050-.910 0-2.300-1.030-3.780-1-1.950.030-3.740 1.130-4.740 2.870-2.020 3.510-.520 8.700 1.450 11.550.970 1.390 2.120 2.960 3.630 2.900 1.460-.060 2.010-.940 3.770-.940s2.260.940 3.800.910c1.570-.030 2.560-1.420 3.520-2.820 1.110-1.620 1.570-3.190 1.590-3.270-.030-.010-3.050-1.170-3.080-4.640ZM14.150 4.060c.800-.970 1.340-2.320 1.190-3.660-1.150.050-2.550.770-3.380 1.740-.740.860-1.390 2.230-1.220 3.550 1.290.100 2.600-.650 3.410-1.630Z" />,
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

/** Кнопки для роли. Внутри приложения и внутри Telegram окна Google и Apple не открываются, поэтому там их нет. */
export const socialButtons = (config, role) => (isTelegram() ? ['telegram'] : [...(isNative() ? [] : ['google', 'telegram', 'apple']), ...(role === 'lawyer' ? ['linkedin'] : [])])
  .filter((name) => config?.[name]?.enabled && (name !== 'telegram' || config.telegram.botId));

/** onError получает готовый текст, '' — убрать прошлую ошибку. bare: без строки о согласии, её показывает сама страница. */
const SocialLogin = ({ config, onSuccess, onError, role = 'client', bare = false }) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState('');
  const sending = useRef(false);
  const names = socialButtons(config, role);
  const list = names.join();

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
        const { data } = await api.post('/auth/linkedin/start', LEGAL);
        sessionStorage.setItem('linkedin-binding', data.binding); // предъявим, когда вернёмся
        window.location.assign(data.authorizationUrl);
        return;
      }
      const provider = PROVIDERS[name];
      if (!provider.ready()) await prepare(provider);
      const answer = await provider.open(config[name]);
      if (!answer || sending.current) return;
      sending.current = true;
      setBusy(name);
      const { data } = await api.post(answer[0], { ...answer[1], ...LEGAL, role });
      onSuccess(data);
    } catch (e) {
      onError(e.response?.data?.error || t(e.response ? 'login.loginError' : 'login.social.windowFailed'));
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
