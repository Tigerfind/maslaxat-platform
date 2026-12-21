import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { loginSuccess } from '../../store/slices/authSlice';
import { CircularProgress } from '@mui/material';
import { Visibility, VisibilityOff } from '../../components/UI/iconSet';
import useCabinetLook from '../../hooks/useCabinetLook';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import Logo from '../../components/Brand/Logo';
import AuthSide from '../../components/Auth/AuthSide';
import LanguageSwitcher from '../../components/LanguageSwitcher';

/** Новый пароль по ссылке из письма — тот же лист, что вход. */
const HOME = { client: '/start', lawyer: '/lawyer/dashboard', admin: '/admin/dashboard' };

const ResetPasswordPage = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { t } = useTranslation();
  useCabinetLook();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token');

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  const [dead, setDead] = useState(!token); // ссылка без токена, просроченная или уже использованная

  // Мёртвую ссылку видно сразу, а не после ввода пароля. Сеть упала — оставляем форму, сервер проверит при отправке.
  useEffect(() => {
    if (!token) return undefined;
    let live = true;
    Promise.resolve(api.post('/auth/reset-password/check', { token }))
      .then((res) => { if (live && res?.data?.valid === false) setDead(true); })
      .catch(() => {});
    return () => { live = false; };
  }, [token]);

  const go = (path) => (e) => { e?.preventDefault(); navigate(path); };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password.length < 8) { setError(t('authFlow.pwMin')); return; }
    if (password !== confirmPassword) { setError(t('authFlow.pwMismatch')); return; }
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post('/auth/reset-password', { token, password });
      // Сервер сразу впускает; с 2FA — на шаг кода, как при обычном входе
      if (data?.twoFactorRequired) { navigate('/login', { replace: true, state: { twoFactor: { tempToken: data.tempToken, email: '' } } }); return; }
      if (data?.token) {
        dispatch(loginSuccess({ user: data.user, token: data.token, role: data.role }));
        navigate(HOME[data.role] || '/start', { replace: true });
        return;
      }
      setSuccess(true); // старый сервер без входа
    } catch (err) {
      // Ссылка мёртвая: ввод пароля бесполезен, сразу предлагаем новую
      if (err.response?.data?.code === 'RESET_TOKEN_INVALID') setDead(true);
      setError(err.response?.data?.error || t('authFlow.error'));
    } finally {
      setLoading(false);
    }
  };

  const eye = (
    <button type="button" aria-pressed={show} aria-label={t(show ? 'register.hidePassword' : 'register.showPassword')} onClick={() => setShow(!show)}>
      {show ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
    </button>
  );

  return (
    <div className="login-page">
      <div className="login-lang"><LanguageSwitcher variant="dropdown" /></div>
      <AuthSide />

      <main className="login-sheet">
        <a className="login-logo" href="/" aria-label="eMaslaXat"><Logo height={32} /></a>
        <h1 className="login-title">{t(success ? 'authFlow.resetDoneTitle' : 'authFlow.resetTitle')}</h1>

        {success ? (
          <>
            <p className="login-hint">{t('authFlow.resetDoneText')}</p>
            <button type="button" className="login-submit" onClick={go('/login')}>{t('authFlow.login')}</button>
          </>
        ) : dead ? (
          <>
            <p role="alert" className="login-error">{error || t('authFlow.resetInvalid')}</p>
            <button type="button" className="login-submit" onClick={go('/forgot-password')}>{t('authFlow.requestNew')}</button>
          </>
        ) : (
          <form onSubmit={handleSubmit} noValidate>
            {error && <p role="alert" className="login-error">{error}</p>}
            <div className="login-field">
              <label htmlFor="reset-password">{t('authFlow.newPassword')}</label>
              <div className="login-pass">
                <input id="reset-password" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password" autoFocus disabled={loading} placeholder={t('register.passwordPlaceholder')} />
                {eye}
              </div>
            </div>
            <label className="login-field"><span>{t('authFlow.confirmPassword')}</span>
              <input type={show ? 'text' : 'password'} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password" disabled={loading} /></label>
            <button type="submit" className="login-submit" disabled={loading || !password || !confirmPassword}>
              {loading ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : t('authFlow.savePassword')}
            </button>
          </form>
        )}

        {!success && <p className="login-foot"><a href="/login" onClick={go('/login')}>{t('authFlow.backToLogin')}</a></p>}
      </main>
    </div>
  );
};

export default ResetPasswordPage;
