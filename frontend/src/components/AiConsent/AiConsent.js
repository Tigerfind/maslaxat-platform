import React, { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import { toast } from 'react-toastify';
import { useTranslation } from '../../i18n';
import { updateProfile } from '../../store/slices/authSlice';
import api from '../../services/api';
import { saveAiConsent, tickAiConsent, tickedAiConsent } from '../../utils/aiConsent';
import LanguageSwitcher from '../LanguageSwitcher';
import Logo from '../Brand/Logo';

/** Сохраняет ответ на сервере и сразу в профиле. */
export const useAiConsent = () => {
  const dispatch = useDispatch();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const answer = async (agree) => {
    setBusy(true);
    try {
      dispatch(updateProfile(await saveAiConsent(api, agree)));
      tickAiConsent(false);
      return true;
    } catch (error) { toast.error(error.response?.data?.error || t('common.error')); return false; } finally { setBusy(false); }
  };
  return [answer, busy];
};

/** Отдельная строка у оферты на регистрации. Не отмечена заранее; без неё аккаунт создаётся, но ИИ выключен до ответа. */
export function AiConsentTick() {
  const { t } = useTranslation();
  const [on, setOn] = useState(tickedAiConsent);
  return (
    <label className="login-legal ai-tick">
      <input type="checkbox" checked={on} onChange={(e) => { setOn(e.target.checked); tickAiConsent(e.target.checked); }} />
      <span>{t('aiConsent.line')} {t('aiConsent.note')} <a href="/privacy" target="_blank" rel="noopener noreferrer">{t('aiConsent.policy')}</a></span>
    </label>
  );
}

let oldServer = false; // сервер ещё без согласия или недоступен: в этот заход не держим человека на пороге

/** Кто вошёл и ещё не отвечал, один раз видит вопрос вместо кабинета. Отметил галочку при регистрации — ответ уходит сам. */
export function AiConsentGate({ children }) {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const consent = useSelector((s) => s.auth.user?.aiConsent);
  const [answer, busy] = useAiConsent();
  const [pass, setPass] = useState(oldServer);
  const [sending, setSending] = useState(tickedAiConsent);

  useEffect(() => {
    if (consent !== undefined || pass) return;
    const skip = () => { oldServer = true; setPass(true); };
    api.get('/auth/me').then(({ data }) => (data.user?.aiConsent === undefined ? skip() : dispatch(updateProfile(data.user))), skip);
  }, [consent, pass, dispatch]);
  useEffect(() => { if (consent === null && sending) answer(true).finally(() => setSending(false)); }, [consent]); // eslint-disable-line react-hooks/exhaustive-deps

  if (pass || typeof consent === 'boolean') return children;
  if (consent === undefined || sending) return <div className="login-page auth-alone" aria-busy="true" />;
  return (
    <div className="login-page auth-alone">
      <div className="login-lang"><LanguageSwitcher variant="dropdown" /></div>
      <main className="login-sheet">
        <Logo height={32} />
        <h1 className="login-title">{t('aiConsent.title')}</h1>
        <p className="ai-gate-line">{t('aiConsent.what')}</p>
        <p className="ai-gate-line">{t('aiConsent.who')}</p>
        <p className="login-legal">{t('aiConsent.whoMaybe')} {t('aiConsent.note')} <a href="/privacy" target="_blank" rel="noopener noreferrer">{t('aiConsent.policy')}</a></p>
        <button type="button" className="login-submit" disabled={busy} onClick={() => answer(true)}>{t('aiConsent.yes')}</button>
        <button type="button" className="login-ghost" disabled={busy} onClick={() => answer(false)}>{t('aiConsent.no')}</button>
        <p className="login-hint">{t('aiConsent.later')}</p>
      </main>
    </div>
  );
}

/** Строка у поля вопроса для того, кто отказался: почему elɘx молчит и как включить. */
export function AiConsentOff() {
  const { t } = useTranslation();
  const off = useSelector((s) => s.auth.user?.aiConsent === false);
  const [answer, busy] = useAiConsent();
  if (!off) return null;
  return <p className="ai-off">{t('aiConsent.off')} <button type="button" disabled={busy} onClick={() => answer(true)}>{t('aiConsent.on')}</button> <Link to="/privacy">{t('aiConsent.policy')}</Link></p>;
}
