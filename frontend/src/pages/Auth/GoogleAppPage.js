import React, { useEffect, useState } from 'react';
import { CircularProgress } from '@mui/material';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import Logo from '../../components/Brand/Logo';
import { GOOGLE_SRC, googleToken, loadScript } from '../../components/Auth/SocialLogin';

/*
  Вход через Google для приложения. Эта страница сайта открыта в системном браузере телефона (там Google пускает вход):
  окно Google → accessToken уходит нашему серверу вместе с sha256 от секрета приложения → одноразовый код → emaslaxat://login#gAppCode=…
  Окно Google открывается только по нажатию: иначе браузер его заблокирует.
*/
const challenge = () => (window.location.hash.match(/c=([a-f0-9]{64})/) || [])[1];

const GoogleAppPage = () => {
  const { t } = useTranslation();
  const [clientId, setClientId] = useState('');
  const [state, setState] = useState(challenge() ? 'loading' : 'stale'); // loading, ready, busy, back, cancelled, failed, stale
  const [back, setBack] = useState('emaslaxat://login');

  useEffect(() => {
    if (state !== 'loading') return;
    Promise.all([api.get('/auth/social/config'), loadScript(GOOGLE_SRC)])
      .then(([{ data }]) => {
        if (!data.google?.enabled) throw new Error('off');
        setClientId(data.google.clientId);
        setState('ready');
      })
      .catch(() => setState('failed'));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- один раз

  const go = async () => {
    setState('busy');
    try {
      const accessToken = await googleToken(clientId);
      if (!accessToken) { setState('cancelled'); return; }
      const { data } = await api.post('/auth/google/app-code', { accessToken, challenge: challenge() });
      const link = `emaslaxat://login#gAppCode=${data.code}`;
      setBack(link);
      setState('back');
      window.location.href = link;
    } catch {
      setState('failed');
    }
  };

  const title = { loading: 'title', ready: 'title', busy: 'title', back: 'backTitle', cancelled: 'cancelledTitle', failed: 'failedTitle', stale: 'failedTitle' }[state];
  const text = { loading: 'text', ready: 'text', busy: 'text', back: 'backText', cancelled: 'cancelledText', failed: 'failedText', stale: 'staleText' }[state];
  return (
    <main className="login-page oauth-back">
      <section className="login-sheet" aria-live="polite">
        <Logo height={28} />
        <h1 className="login-title">{t(`googleApp.${title}`)}</h1>
        <p className="login-hint">{t(`googleApp.${text}`)}</p>
        {['loading', 'ready', 'busy', 'cancelled'].includes(state) && (
          <button type="button" className="login-submit" disabled={state === 'loading' || state === 'busy'} onClick={go}>
            {state === 'busy' || state === 'loading' ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : t('login.social.google')}
          </button>
        )}
        {state !== 'loading' && state !== 'ready' && state !== 'busy' && (
          <a className={state === 'back' ? 'login-submit' : 'login-hint'} href={state === 'back' ? back : 'emaslaxat://login'} style={{ display: 'block', textAlign: 'center', marginTop: 12 }}>{t('googleApp.open')}</a>
        )}
      </section>
    </main>
  );
};

export default GoogleAppPage;
