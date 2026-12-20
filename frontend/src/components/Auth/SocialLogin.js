import React, { useEffect, useRef, useState } from 'react';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import { isNative } from '../../utils/native';
import LegalNote from './LegalNote';
import { LEGAL_VERSION } from '../../constants/legal';

/*
  Соц-вход (Google / Telegram). Кнопки показываются только если провайдер
  включён на сервере (заданы ключи). Без ключей компонент ничего не рендерит.
  Внешние скрипты провайдеров загружаются лениво и только при необходимости.
*/

let gisPromise = null;
function loadGoogleScript() {
  if (window.google && window.google.accounts && window.google.accounts.id) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return gisPromise;
}

// Google и Telegram рисуют свои кнопки со значками сами; у LinkedIn кнопка наша
const LinkedInMark = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#0A66C2" d="M4 2h16a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" /><path fill="#fff" d="M5.5 9.5h3V18h-3zM7 5.5A1.6 1.6 0 1 1 7 8.700a1.6 1.6 0 0 1 0-3.200ZM10.300 9.500h2.800v1.200c.5-.8 1.400-1.400 2.700-1.400 2.300 0 3 1.500 3 3.700v5h-3v-4.500c0-1.100-.3-1.800-1.200-1.800-1 0-1.400.7-1.400 1.800V18h-2.900z" /></svg>
);

/** bare: без черты «или войти через» и строки о согласии — их показывает сама страница регистрации. */
const SocialLogin = ({ onSuccess, onError, role = 'client', bare = false }) => {
  const { t } = useTranslation();
  const [config, setConfig] = useState(null);
  const googleBtnRef = useRef(null);
  const tgRef = useRef(null);

  useEffect(() => {
    let alive = true;
    api.get('/auth/social/config')
      .then(({ data }) => { if (alive) setConfig(data); })
      .catch(() => { if (alive) setConfig(null); });
    return () => { alive = false; };
  }, []);

  // ── Google Identity Services ──
  useEffect(() => {
    if (!config || !config.google || !config.google.enabled || !googleBtnRef.current) return undefined;
    let cancelled = false;
    loadGoogleScript().then(() => {
      if (cancelled || !window.google || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: config.google.clientId,
        callback: async (resp) => {
          try {
            const { data } = await api.post('/auth/google', { credential: resp.credential, acceptedTerms: true, legalVersion: LEGAL_VERSION });
            onSuccess(data);
          } catch (e) { if (onError) onError(e); }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'outline', size: 'large', width: 300, text: 'continue_with', shape: 'rectangular',
      });
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [config, role]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Telegram Login Widget ──
  useEffect(() => {
    if (!config || !config.telegram || !config.telegram.enabled || !tgRef.current) return undefined;
    // Виджет вызывает глобальную функцию по имени из data-onauth
    window.__maslaxatTelegramAuth = async (user) => {
      try {
        const { data } = await api.post('/auth/telegram', { ...user, acceptedTerms: true, legalVersion: LEGAL_VERSION });
        onSuccess(data);
      } catch (e) { if (onError) onError(e); }
    };
    const s = document.createElement('script');
    s.src = 'https://telegram.org/js/telegram-widget.js?22';
    s.async = true;
    s.setAttribute('data-telegram-login', config.telegram.botUsername);
    s.setAttribute('data-size', 'large');
    s.setAttribute('data-radius', '10');
    s.setAttribute('data-onauth', '__maslaxatTelegramAuth(user)');
    s.setAttribute('data-request-access', 'write');
    tgRef.current.innerHTML = '';
    tgRef.current.appendChild(s);
    return () => {};
  }, [config, role]); // eslint-disable-line react-hooks/exhaustive-deps

  // Внутри приложения окно Google не открывается (правило Google для встроенных браузеров), поэтому там его нет
  const googleOn = !isNative() && role !== 'lawyer' && config && config.google && config.google.enabled;
  const telegramOn = !isNative() && role !== 'lawyer' && config && config.telegram && config.telegram.enabled;
  const linkedinOn = role === 'lawyer' && config?.linkedin?.enabled;
  if (!googleOn && !telegramOn && !linkedinOn) return null;

  const startLinkedIn = async () => {
    try {
      const { data } = await api.post('/auth/linkedin/start', {
        acceptedTerms: true,
        legalVersion: LEGAL_VERSION,
      });
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      if (onError) onError(error);
    }
  };

  return (
    <div className="login-social">
      {!bare && <p className="login-or"><span>{t('login.social.or')}</span></p>}
      {googleOn && <div ref={googleBtnRef} />}
      {telegramOn && <div ref={tgRef} />}
      {linkedinOn && <button type="button" className="login-ghost" onClick={startLinkedIn}><LinkedInMark />{t('login.social.linkedin')}</button>}
      {!bare && <LegalNote />}
    </div>
  );
};

export default SocialLogin;
