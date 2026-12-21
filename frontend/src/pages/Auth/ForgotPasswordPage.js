import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CircularProgress } from '@mui/material';
import useCabinetLook from '../../hooks/useCabinetLook';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import Logo from '../../components/Brand/Logo';
import AuthSide from '../../components/Auth/AuthSide';
import LanguageSwitcher from '../../components/LanguageSwitcher';

/** «Забыли пароль?» — тот же лист, что вход: человек пришёл со входа и должен остаться «там же». */
const ForgotPasswordPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { t } = useTranslation();
  useCabinetLook();
  // Адрес, введённый на входе, не заставляем печатать второй раз
  const [email, setEmail] = useState(() => {
    try { return location.state?.email || localStorage.getItem('rememberedEmail') || ''; } catch { return ''; }
  });
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  // Без почты на сервере письмо не уйдёт: говорим об этом сразу, а не после ввода адреса
  const [emailOff, setEmailOff] = useState(false);
  useEffect(() => { api.get('/system/capabilities').then(({ data }) => setEmailOff(data?.email === false)).catch(() => {}); }, []);

  const toLogin = (e) => { e?.preventDefault(); navigate('/login'); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!email.trim()) { setError(t('login.errEmailRequired')); return; }
    setLoading(true);
    setError('');
    try {
      await api.post('/auth/forgot-password', { email: email.trim() });
      setSent(true);
    } catch (err) {
      setError(err.response?.data?.error || t('authFlow.error'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-lang"><LanguageSwitcher variant="dropdown" /></div>
      <AuthSide />

      <main className="login-sheet">
        <a className="login-logo" href="/" aria-label="eMaslaXat"><Logo height={32} /></a>
        <h1 className="login-title">{t(sent ? 'authFlow.sentTitle' : 'authFlow.forgotTitle')}</h1>

        {emailOff && !sent ? (
          <p className="login-hint">{t('authFlow.emailOff')}</p>
        ) : sent ? (
          <p className="login-hint">{t('authFlow.sentText')}</p>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            <p className="login-hint">{t('authFlow.forgotIntro')}</p>
            {error && <p role="alert" className="login-error">{error}</p>}
            <label className="login-field"><span>Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus
                maxLength={254} disabled={loading} placeholder="email@example.com" /></label>
            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : t('authFlow.sendLink')}
            </button>
          </form>
        )}

        <p className="login-foot"><a href="/login" onClick={toLogin}>{t('authFlow.backToLogin')}</a></p>
      </main>
    </div>
  );
};

export default ForgotPasswordPage;
