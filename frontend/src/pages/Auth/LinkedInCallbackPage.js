import React, { useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { loginSuccess } from '../../store/slices/authSlice';
import { useTranslation } from '../../i18n';
import Logo from '../../components/Brand/Logo';
import { closeBrowser, isNative } from '../../utils/native';

const LinkedInCallbackPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [error, setError] = useState('');
  const started = useRef(false);
  const [linkMode, setLinkMode] = useState(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Вход начат в приложении, а LinkedIn вернул в браузер телефона: отдаём ответ приложению (отметку ставит linkedin-app.html)
    const fromApp = Number(localStorage.getItem('linkedin-from-app') || 0);
    if (!isNative() && fromApp > Date.now() - 15 * 60e3) {
      localStorage.removeItem('linkedin-from-app');
      window.location.replace(`emaslaxat://oauth/linkedin${window.location.hash}`);
      return;
    }
    closeBrowser();
    const params = new URLSearchParams(window.location.hash.slice(1));
    const ticket = params.get('ticket');
    const mode = params.get('mode') || 'register';
    setLinkMode(mode === 'link');
    const providerError = params.get('error');
    window.history.replaceState({}, document.title, window.location.pathname);
    if (providerError || !ticket) {
      setError(providerError === 'cancelled' ? 'cancelled' : 'failed');
      return;
    }
    const endpoint = mode === 'link' ? '/auth/linkedin/link/complete' : '/auth/linkedin/complete';
    const binding = localStorage.getItem('linkedin-binding');
    localStorage.removeItem('linkedin-binding');
    api.post(endpoint, { ticket, binding })
      .then(({ data }) => {
        if (mode === 'link') {
          navigate('/settings?linkedin=connected', { replace: true });
          return;
        }
        if (data.twoFactorRequired) {
          navigate('/login', {
            replace: true,
            state: { twoFactor: { tempToken: data.tempToken, email: '' } },
          });
          return;
        }
        dispatch(loginSuccess({ user: data.user, token: data.token, role: data.role }));
        navigate(data.role === 'lawyer' ? '/lawyer/dashboard' : '/start', { replace: true });
      })
      .catch((requestError) => setError(requestError.response?.data?.code === 'ACCOUNT_LINK_REQUIRED' ? 'exists' : 'failed'));
  }, [dispatch, navigate, t]);

  // exists: почта уже на сайте — войти ею и привязать LinkedIn в настройках; link: начинали из настроек — туда и вернуть
  const back = linkMode ? '/settings' : '/login';
  const text = { exists: t('login.social.linkedinAccountExists'), cancelled: t('linkedinBack.cancelled'), failed: t('linkedinBack.failed') }[error];
  return (
    <main className="login-page oauth-back">
      <section className="login-sheet" aria-live="polite">
        <Logo height={28} />
        {!error ? (
          <>
            <h1 className="login-title" role="status">{t('login.social.linkedinCompleting')}</h1>
            <p className="login-hint">{t('linkedinBack.wait')}</p>
            <span className="oauth-back-line" aria-hidden="true" />
          </>
        ) : (
          <>
            <h1 className="login-title">{t(error === 'cancelled' ? 'linkedinBack.cancelledTitle' : 'login.social.linkedinErrorTitle')}</h1>
            <p role="alert" className="login-hint">{text}</p>
            <button type="button" className="login-submit" onClick={() => navigate(back, { replace: true })}>
              {t(linkMode ? 'linkedinBack.toSettings' : error === 'exists' ? 'linkedinBack.byEmail' : 'common.retry')}
            </button>
          </>
        )}
      </section>
    </main>
  );
};

export default LinkedInCallbackPage;
