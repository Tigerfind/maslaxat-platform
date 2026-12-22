import React, { useEffect, useState } from 'react';
import { tickAiConsent } from '../../utils/aiConsent';
import { useLocation, useNavigate } from 'react-router-dom';
import { returnPath } from '../../utils/returnPath';
import { useDispatch, useSelector } from 'react-redux';
import { CircularProgress } from '@mui/material';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Visibility, VisibilityOff } from '../../components/UI/iconSet';
import { loginStart, loginSuccess, loginFailure } from '../../store/slices/authSlice';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import SocialLogin, { socialButtons, useSocialConfig } from '../../components/Auth/SocialLogin';
import Icon from '../../components/UI/Icon';
import PhoneAuth from '../../components/Auth/PhoneAuth';
import Logo, { meetLogo } from '../../components/Brand/Logo';
import useCabinetLook from '../../hooks/useCabinetLook';
import AuthSide from '../../components/Auth/AuthSide';
import { isNative } from '../../utils/native';

/**
 * MaslaXat Unified Login Page
 * Single elegant login form for all user types with demo access
 */
const LoginPage = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const { loading, error } = useSelector((state) => state.auth);
  const { t } = useTranslation();

  const isDev = import.meta.env.DEV;

  // галочка об ИИ относится к регистрации: вошёл готовым аккаунтом — ответит сам
  useEffect(() => tickAiConsent(false), []);

  const [activeTab, setActiveTab] = useState(new URLSearchParams(location.search).get('role') === 'lawyer' ? 1 : 0);
  const [formData, setFormData] = useState({
    email: localStorage.getItem('rememberedEmail') || '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(Boolean(localStorage.getItem('rememberedEmail')));
  const [touched, setTouched] = useState({ email: false, password: false });
  const [twoFA, setTwoFA] = useState(() => ({
    required: Boolean(location.state?.twoFactor?.tempToken),
    tempToken: location.state?.twoFactor?.tempToken || null,
    code: '', error: '', loading: false,
    email: location.state?.twoFactor?.email || '',
  }));
  const [phoneMode, setPhoneMode] = useState(false); // вход по номеру телефона
  const social = useSocialConfig();
  const still = useReducedMotion();
  // Кто уже входил по почте, видит форму сразу; остальным она открывается ссылкой
  const [emailOpen, setEmailOpen] = useState(Boolean(formData.email));
  const [emailAsked, setEmailAsked] = useState(false);

  // Демо-вход — только в локальной разработке: в сборку для сайта эти данные не попадают
  const DEMO = import.meta.env.DEV ? {
    client: { email: 'client@maslaxat.uz', password: 'client123' },
    lawyer: { email: 'ivanov@maslaxat.uz', password: 'lawyer123' },
    admin: { email: 'admin@maslaxat.uz', password: 'admin123' },
  } : {};

  const userTypes = [
    { label: t('login.client'), role: 'client' },
    { label: t('login.lawyer'), role: 'lawyer' },
    { label: t('login.admin'), role: 'admin' },
  ];

  const currentUserType = userTypes[activeTab];

  // Инлайн-валидация
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email);
  const emailError = touched.email && !formData.email ? t('login.errEmailRequired')
    : touched.email && !emailValid ? t('login.errEmailInvalid') : '';
  const passwordError = touched.password && !formData.password ? t('login.errPasswordRequired') : '';
  const formValid = emailValid && Boolean(formData.password);

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };
  const handleBlur = (e) => setTouched((prev) => ({ ...prev, [e.target.name]: true }));

  const dashboardMap = { client: '/start', lawyer: '/lawyer/dashboard', admin: '/admin/dashboard' };

  const finishLogin = (data, email) => {
    const { user, token, role } = data;
    if (rememberMe) localStorage.setItem('rememberedEmail', email);
    else localStorage.removeItem('rememberedEmail');
    dispatch(loginSuccess({ user, token, role }));
    navigate(returnPath() || dashboardMap[role] || '/start');
  };

  const finishAlternativeLogin = (data) => {
    if (data.twoFactorRequired) {
      setTwoFA({ required: true, tempToken: data.tempToken, code: '', error: '', loading: false, email: '' });
      return;
    }
    finishLogin(data, data.user?.email || '');
  };

  const performLogin = async (email, password) => {
    dispatch(loginStart());
    try {
      const response = await api.post('/auth/login', { email, password });

      // Аккаунт с 2FA — переходим ко второму шагу (ввод кода), токен пока не выдан
      if (response.data.twoFactorRequired) {
        dispatch(loginFailure(null)); // сбрасываем loading без ошибки
        setTwoFA({ required: true, tempToken: response.data.tempToken, code: '', error: '', loading: false, email });
        return;
      }

      finishLogin(response.data, email);
    } catch (err) {
      // сервер пишет ошибку по-русски — частую (неверный пароль) показываем на языке страницы
      const message = err.response?.status === 401 ? t('login.invalidCredentials') : err.response?.data?.error || err.message || t('login.loginError');
      dispatch(loginFailure(message));
    }
  };

  const submit2FA = async (e) => {
    e.preventDefault();
    const code = twoFA.code.trim();
    if (!code) return;
    setTwoFA((p) => ({ ...p, loading: true, error: '' }));
    try {
      const response = await api.post('/auth/login/2fa', { tempToken: twoFA.tempToken, code });
      finishLogin(response.data, twoFA.email);
    } catch (err) {
      const message = err.response?.data?.error || t('login.twoFA.error');
      setTwoFA((p) => ({ ...p, loading: false, error: message }));
    }
  };

  const cancel2FA = () => setTwoFA({ required: false, tempToken: null, code: '', error: '', loading: false, email: '' });

  const handleDemoLogin = (role) => {
    const demo = DEMO[role];
    if (demo) performLogin(demo.email, demo.password);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    setTouched({ email: true, password: true });
    if (!formValid) return;
    performLogin(formData.email, formData.password);
  };

  // Экран входа показывает кабинет выбранной роли: клиент — бумага и бронза, юрист — графит и янтарь.
  // Те же атрибуты на <html>, что ставит GlassShell, поэтому цвета и стекло берутся из общих токенов.
  const lawyer = currentUserType.role === 'lawyer';
  useCabinetLook(lawyer);
  const admin = currentUserType.role === 'admin';
  const noSocial = Boolean(social) && !socialButtons(social, currentUserType.role).length;
  const showForm = admin || emailOpen || noSocial;
  const pickRole = (index) => { setActiveTab(index); setPhoneMode(false); setEmailAsked(false); dispatch(loginFailure(null)); meetLogo(); };
  const socialLogin = !twoFA.required && !phoneMode && !admin && (
    <SocialLogin config={social} role={currentUserType.role} onSuccess={finishAlternativeLogin} onError={(text) => dispatch(loginFailure(text || null))} />
  );

  return (
    <div className="login-page">
      <div className="login-lang"><LanguageSwitcher variant="dropdown" /></div>

      <AuthSide lawyer={lawyer} />

      <main className="login-sheet">
        <a className="login-logo" href="/" aria-label="eMaslaXat"><Logo height={32} tile={lawyer} /></a>

        <div role="radiogroup" aria-label={t('login.selectRole')} className="login-roles">
          {userTypes.slice(0, 2).map((type, index) => (
            <button key={type.role} type="button" role="radio" aria-checked={activeTab === index} onClick={() => pickRole(index)}>{type.label}</button>
          ))}
        </div>

        {error && <p role="alert" className="login-error">{error}</p>}
        {/* Только после ошибки: набирать кириллицей не запрещено, но чаще это забытая раскладка */}
        {error && /[\u0400-\u04FF]/.test(formData.password) && <p className="login-hint">{t('login.passwordLayout')}</p>}

        {twoFA.required && (
          <form onSubmit={submit2FA}>
            <h2>{t('login.twoFA.title')}</h2>
            <p className="login-hint">{t('login.twoFA.subtitle')}</p>
            {twoFA.error && <p role="alert" className="login-error">{twoFA.error}</p>}
            <label className="login-field">
              <span>{t('login.twoFA.codeLabel')}</span>
              <input autoFocus value={twoFA.code} onChange={(e) => setTwoFA((p) => ({ ...p, code: e.target.value }))} placeholder="123456" inputMode="text" autoComplete="one-time-code" maxLength={9} />
            </label>
            <button type="submit" className="login-submit" disabled={twoFA.loading || !twoFA.code.trim()}>{twoFA.loading ? t('login.twoFA.checking') : t('login.twoFA.submit')}</button>
            <button type="button" className="login-link" onClick={cancel2FA}>{t('login.twoFA.back')}</button>
            <p className="login-hint">{t('login.twoFA.lost')} <a href="mailto:support@maslaxat.uz">support@maslaxat.uz</a></p>
          </form>
        )}

        {!twoFA.required && !phoneMode && <h1 className="login-title">{t(admin ? 'login.admin' : 'login.social.title')}</h1>}

        {socialLogin}

        {social && !admin && !twoFA.required && !phoneMode && !noSocial && (
          <button type="button" className="login-link" aria-expanded={emailOpen} onClick={() => { setEmailOpen(!emailOpen); setEmailAsked(true); }}>{t('login.social.byEmail')}</button>
        )}

        <AnimatePresence initial={false}>
        {!twoFA.required && !phoneMode && showForm && (
          <motion.form key="email" className="login-email" onSubmit={handleSubmit} noValidate
            initial={still ? false : { opacity: 0, height: 0, overflow: 'hidden' }} animate={{ opacity: 1, height: 'auto', transitionEnd: { overflow: 'visible' } }}
            exit={still ? undefined : { opacity: 0, height: 0, overflow: 'hidden' }} transition={{ duration: 0.26, ease: [0.2, 0.8, 0.2, 1] }}>
            <label className="login-field">
              <span>Email</span>
              <input name="email" type="email" autoComplete="username" autoCapitalize="none" enterKeyHint="next" autoFocus={emailAsked} value={formData.email} onChange={handleChange} onBlur={handleBlur}
                aria-invalid={Boolean(emailError)} placeholder={DEMO[currentUserType.role]?.email || 'email@example.com'} />
              {emailError && <small role="alert">{emailError}</small>}
            </label>
            <div className="login-field">
              <label htmlFor="login-password">{t('login.password')}</label>
              <div className="login-pass">
                <input id="login-password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" enterKeyHint="go" value={formData.password}
                  onChange={handleChange} onBlur={handleBlur} aria-invalid={Boolean(passwordError)} />
                <button type="button" aria-pressed={showPassword} title={t(showPassword ? 'login.hide' : 'login.show')} aria-label={t(showPassword ? 'login.hide' : 'login.show')} onClick={() => setShowPassword(!showPassword)}>
                  {showPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                </button>
              </div>
              {passwordError && <small role="alert">{passwordError}</small>}
            </div>
            <div className="login-row">
              <label><input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} />{t('login.rememberMe')}</label>
              <button type="button" className="login-link" onClick={() => navigate('/forgot-password', { state: { email: formData.email } })}>{t('login.forgotPassword')}</button>
            </div>
            <button type="submit" className="login-submit" disabled={loading}>
              {loading ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : t('login.login')}
            </button>
          </motion.form>
        )}
        </AnimatePresence>

        {/* Вход/регистрация по телефону (номер → код) */}
        {!twoFA.required && (phoneMode ? (
          <>
            <PhoneAuth onSuccess={finishAlternativeLogin} />
            <button type="button" className="login-link" onClick={() => setPhoneMode(false)}>{t('phoneAuth.useEmail')}</button>
          </>
        ) : social?.phone?.enabled && <button type="button" className="login-ghost" onClick={() => setPhoneMode(true)}><Icon name="phone" />{t('phoneAuth.usePhone')}</button>)}

        {/* Демо-вход: только в dev */}
        {isDev && !twoFA.required && !phoneMode && (
          <p className="login-demo">
            {t('login.demoQuickLogin')}:
            {userTypes.filter((u) => DEMO[u.role]).map((u) => (
              <button key={u.role} type="button" className="login-link" onClick={() => handleDemoLogin(u.role)} disabled={loading}>{u.label}</button>
            ))}
          </p>
        )}

        <p className="login-foot">
          {t('login.noAccount')} <a href="/register" onClick={(e) => { e.preventDefault(); navigate(lawyer ? '/register?role=lawyer' : '/register'); }}>{t('login.register')}</a>
        </p>
        {!isNative() && <p className="login-foot">
          <button type="button" className="login-link" aria-pressed={activeTab === 2} onClick={() => pickRole(activeTab === 2 ? 0 : 2)}>{t('login.admin')}</button>
        </p>}
      </main>
    </div>
  );
};

export default LoginPage;
