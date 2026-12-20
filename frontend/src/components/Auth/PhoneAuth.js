import React, { useState } from 'react';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import LegalNote from './LegalNote';
import { LEGAL_VERSION } from '../../constants/legal';

/**
 * Вход/регистрация по номеру телефона + одноразовый код (SMS).
 * onSuccess(data) — data = { user, token, role }; вызывается после верификации.
 * В dev (без SMS-провайдера) сервер возвращает devCode — показываем его для теста.
 */
export default function PhoneAuth({ onSuccess }) {
  const { t } = useTranslation();
  const [step, setStep] = useState('phone'); // 'phone' | 'code'
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [needName, setNeedName] = useState(false);
  const [needLegal, setNeedLegal] = useState(false);
  const [devCode, setDevCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const requestCode = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/auth/phone/request', { phone });
      setDevCode(res.data?.devCode || '');
      setStep('code');
    } catch (e) {
      setError(e.response?.data?.error || t('phoneAuth.requestErr'));
    } finally { setLoading(false); }
  };

  const verify = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/auth/phone/verify', {
        phone, code, ...(name ? { name } : {}), acceptedTerms: needName || needLegal, legalVersion: LEGAL_VERSION,
      });
      onSuccess(res.data);
    } catch (e) {
      if (e.response?.data?.needName) {
        setNeedName(true);
        setError(t('phoneAuth.needName'));
      } else if (e.response?.data?.needLegal) {
        setNeedLegal(true);
        setError(t('phoneAuth.needLegal'));
      } else {
        setError(e.response?.data?.error || t('phoneAuth.verifyErr'));
      }
    } finally { setLoading(false); }
  };

  if (step === 'phone') {
    return (
      <form onSubmit={requestCode}>
        <label className="login-field"><span>{t('phoneAuth.phonePlaceholder')}</span>
          <input type="tel" autoFocus autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+998 90 123 45 67" /></label>
        {error && <p role="alert" className="login-error">{error}</p>}
        <button type="submit" className="login-submit" disabled={loading || phone.replace(/\D/g, '').length < 9}>{loading ? t('phoneAuth.sending') : t('phoneAuth.getCode')}</button>
      </form>
    );
  }

  return (
    <form onSubmit={verify}>
      <p className="login-hint">{t('phoneAuth.sentTo')} {phone}</p>
      {devCode && <p className="login-hint">{t('phoneAuth.devCode')}: <b>{devCode}</b></p>}
      <label className="login-field login-code"><span>{t('phoneAuth.codePlaceholder')}</span>
        <input autoFocus inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} maxLength={6} /></label>
      {needName && <label className="login-field"><span>{t('phoneAuth.namePlaceholder')}</span><input autoFocus autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></label>}
      {error && <p role={needName ? 'status' : 'alert'} className={needName ? 'login-hint' : 'login-error'}>{error}</p>}
      <button type="submit" className="login-submit" disabled={loading || code.length < 6 || (needName && name.trim().length < 2)}>{loading ? t('phoneAuth.checking') : t('phoneAuth.verify')}</button>
      {(needName || needLegal) && <LegalNote />}
      <button type="button" className="login-link" onClick={() => { setStep('phone'); setCode(''); setNeedName(false); setNeedLegal(false); setError(''); }}>{t('phoneAuth.changeNumber')}</button>
    </form>
  );
}
