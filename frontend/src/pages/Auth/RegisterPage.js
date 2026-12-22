import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { CircularProgress } from '@mui/material';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Visibility, VisibilityOff } from '../../components/UI/iconSet';
import { loginSuccess } from '../../store/slices/authSlice';
import SocialLogin, { socialButtons, useSocialConfig } from '../../components/Auth/SocialLogin';
import Icon from '../../components/UI/Icon';
import PhoneAuth from '../../components/Auth/PhoneAuth';
import LegalNote from '../../components/Auth/LegalNote';
import { AiConsentTick } from '../../components/AiConsent/AiConsent';
import AuthSide from '../../components/Auth/AuthSide';
import api from '../../services/api';
import useCabinetLook from '../../hooks/useCabinetLook';
import { useTranslation } from '../../i18n';
import Logo, { meetLogo } from '../../components/Brand/Logo';
import { SPECIALIZATION_NAMES } from '../../constants/specializations';
import { specLabel } from '../../utils/specLabel';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { LEGAL_VERSION } from '../../constants/legal';
import { pendingGuest } from '../../utils/guestAsk';

const HOME = { client: '/start', lawyer: '/lawyer/dashboard' };

/** Регистрация одним листом: быстрый вход сверху, почта ниже. У юриста вторым шагом — области права. */
const RegisterPage = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const still = useReducedMotion();
  const { isAuthenticated, role: authenticatedRole } = useSelector((state) => state.auth);
  const { t } = useTranslation();
  const social = useSocialConfig();
  const [searchParams] = useSearchParams();
  const [role, setRole] = useState(searchParams.get('role') === 'lawyer' ? 'lawyer' : 'client');
  const lawyer = role === 'lawyer';
  useCabinetLook(lawyer);
  const [asked] = useState(() => sessionStorage.getItem('caseDraft') || pendingGuest()?.question); // с чем человек пришёл с главной
  const [step, setStep] = useState('account'); // account | phone | spec
  // Свой признак отправки: глобальный auth.loading разбирает роутер и ломает переход после регистрации
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', specializations: [] });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const submittingRef = useRef(false);
  const registeredHere = useRef(false);

  useEffect(() => {
    if (isAuthenticated && !registeredHere.current) navigate(HOME[authenticatedRole] || '/start', { replace: true });
  }, [isAuthenticated, authenticatedRole, navigate]);

  const pickRole = (next) => { setRole(next); setStep('account'); setError(''); meetLogo(); };
  const set = (e) => { setForm({ ...form, [e.target.name]: e.target.value }); setError(''); };
  const toggleSpec = (sp) => { setError(''); setForm((f) => ({ ...f, specializations: f.specializations.includes(sp) ? f.specializations.filter((x) => x !== sp) : [...f.specializations, sp] })); };

  const problem = () => {
    if (step === 'spec') return form.specializations.length ? '' : 'register.specRequired';
    if (form.name.trim().length < 2) return 'register.nameMin';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return 'register.emailInvalid';
    if (form.password.length < 8) return 'register.passwordMin';
    if (new TextEncoder().encode(form.password).length > 72) return 'register.passwordMax';
    return '';
  };

  const submit = async (e) => {
    e.preventDefault();
    const wrong = problem();
    if (wrong) { setError(t(wrong)); return; }
    if (lawyer && step === 'account') { setError(''); setStep('spec'); return; }
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const { data } = await api.post('/auth/register', {
        name: form.name.trim(), email: form.email.trim().toLowerCase(), password: form.password, role,
        acceptedTerms: true, legalVersion: LEGAL_VERSION,
        ...(lawyer ? { specializations: form.specializations } : {}),
      }, { timeout: 45000 }); // сервер ждёт отправку письма с кодом: медленная почта не должна обрывать уже созданный аккаунт
      registeredHere.current = true;
      navigate('/verify-email', { replace: true, state: { verificationDelivery: data.verificationDelivery } });
      dispatch(loginSuccess({ user: data.user, token: data.token, role: data.user.role }));
    } catch (err) {
      const code = err.response?.data?.code;
      const key = { EMAIL_EXISTS: 'register.emailExists', PHONE_EXISTS: 'register.phoneExists', SPECIALIZATION_REQUIRED: 'register.specRequired' }[code];
      setError(key ? t(key) : (err.response?.data?.error || t('register.regError')));
      if (code === 'EMAIL_EXISTS') setStep('account'); // почту меняют на первом шаге
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // Телефон, Google, Telegram, LinkedIn: аккаунт готов сразу, почту подтверждать не нужно
  const quickDone = (data) => {
    if (data.twoFactorRequired) { navigate('/login', { replace: true, state: { twoFactor: { tempToken: data.tempToken, email: '' } } }); return; }
    registeredHere.current = true;
    dispatch(loginSuccess({ user: data.user, token: data.token, role: data.role }));
    navigate(HOME[data.role] || '/start', { replace: true });
  };

  return (
    <div className="login-page">
      <div className="login-lang"><LanguageSwitcher variant="dropdown" /></div>
      <AuthSide lawyer={lawyer} />

      <main className="login-sheet">
        <a className="login-logo" href="/" aria-label="eMaslaXat"><Logo height={32} tile={lawyer} /></a>
        <h1 className="login-title">{t('register.title')}</h1>
        <div role="radiogroup" aria-label={t('register.stepRoleTitle')} className="login-roles">
          {[['client', t('register.roleClient')], ['lawyer', t('register.roleLawyer')]].map(([value, label]) => (
            <button key={value} type="button" role="radio" aria-checked={role === value} disabled={submitting} onClick={() => pickRole(value)}>{label}</button>
          ))}
        </div>

        {asked && !lawyer && <p className="login-asked">{t('register.yourQuestion')} <q>{asked}</q></p>}

        {error && step !== 'spec' && <p role="alert" className="login-error">{error}</p>}

        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={step} className="login-step" initial={still ? false : { opacity: 0, x: 18 }} animate={{ opacity: 1, x: 0 }} exit={still ? undefined : { opacity: 0, x: -18 }} transition={{ duration: 0.2 }}>
            {step === 'phone' && <>
              <PhoneAuth onSuccess={quickDone} />
              <AiConsentTick />
              <button type="button" className="login-link" onClick={() => setStep('account')}>{t('register.byEmail')}</button>
            </>}

            {step === 'account' && <>
              {!lawyer && social?.phone?.enabled && <button type="button" className="login-ghost" onClick={() => { setError(''); setStep('phone'); }}><Icon name="phone" />{t('register.byPhone')}</button>}
              <SocialLogin bare config={social} role={role} onSuccess={quickDone} onError={setError} />
              {lawyer && social?.linkedin?.enabled && <p className="login-hint">{t('register.linkedinBrings')}</p>}
              {(!social || (!lawyer && social.phone?.enabled) || socialButtons(social, role).length > 0) && <p className="login-or"><span>{t('register.orEmail')}</span></p>}
              <form onSubmit={submit} noValidate>
                <label className="login-field"><span>{t('register.fullName')}</span>
                  <input name="name" value={form.name} onChange={set} autoComplete="name" maxLength={100} disabled={submitting} placeholder={t('register.namePlaceholder')} /></label>
                <label className="login-field"><span>Email</span>
                  <input name="email" type="email" value={form.email} onChange={set} autoComplete="email" maxLength={254} disabled={submitting} placeholder="email@example.com" /></label>
                <div className="login-field">
                  <label htmlFor="register-password">{t('register.password')}</label>
                  <div className="login-pass">
                    <input id="register-password" name="password" type={showPassword ? 'text' : 'password'} value={form.password} onChange={set} autoComplete="new-password" disabled={submitting} placeholder={t('register.passwordPlaceholder')} />
                    <button type="button" aria-pressed={showPassword} aria-label={t(showPassword ? 'register.hidePassword' : 'register.showPassword')} onClick={() => setShowPassword(!showPassword)}>
                      {showPassword ? <VisibilityOff fontSize="small" /> : <Visibility fontSize="small" />}
                    </button>
                  </div>
                </div>
                <LegalNote />
                <AiConsentTick />
                <button type="submit" className="login-submit" disabled={submitting}>{submitting ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : t(lawyer ? 'register.next' : 'register.submit')}</button>
              </form>
            </>}

            {step === 'spec' && (
              <form onSubmit={submit} noValidate>
                <h2>{t('register.stepSpecTitle')}</h2>
                <p className="login-hint">{t('register.stepSpecSub')}</p>
                <div className="login-specs">
                  {SPECIALIZATION_NAMES.map((sp) => <button key={sp} type="button" aria-pressed={form.specializations.includes(sp)} disabled={submitting} onClick={() => toggleSpec(sp)}>{specLabel(t, sp)}</button>)}
                </div>
                <p className="login-hint">{t('register.lawyerNote')}</p>
                {error && <p role="alert" className="login-error">{error}</p>}
                <button type="submit" className="login-submit" disabled={submitting}>{submitting ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : t('register.submitLawyer')}</button>
                <button type="button" className="login-link" onClick={() => { setError(''); setStep('account'); }}>{t('register.back')}</button>
              </form>
            )}
          </motion.div>
        </AnimatePresence>

        <p className="login-foot">{t('login.hasAccount')} <a href="/login" onClick={(e) => { e.preventDefault(); navigate(lawyer ? '/login?role=lawyer' : '/login'); }}>{t('login.login')}</a></p>
      </main>
    </div>
  );
};

export default RegisterPage;
