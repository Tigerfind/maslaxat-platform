import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { CircularProgress } from '@mui/material';
import useCabinetLook from '../../hooks/useCabinetLook';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import Logo from '../../components/Brand/Logo';
import AuthSide from '../../components/Auth/AuthSide';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { savePromo, dropPromo, promoDoneText, promoFailText } from '../../utils/pendingPromo';
import '../../components/promoLink.css';
import { celebratePlan } from '../../components/Plan/PlanMoment';

const HOME = { client: '/start', lawyer: '/lawyer/dashboard', admin: '/admin/dashboard' };

/**
 * Ссылка с кодом. Не проверяет код без входа: публичная проверка помогала бы подбирать коды.
 * Гость — код запоминается до входа любым способом; вошедший — одно нажатие «Применить».
 */
const PromoLinkPage = () => {
  useCabinetLook();
  const { code: raw } = useParams();
  const code = String(raw || '').trim().toUpperCase().slice(0, 32);
  const navigate = useNavigate();
  const { t, language } = useTranslation();
  const { isAuthenticated, role } = useSelector((s) => s.auth);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null); // { text, booking? }
  const [error, setError] = useState('');

  useEffect(() => { if (code) savePromo(code); }, [code]);

  const apply = async () => {
    setBusy(true); setError('');
    try {
      const res = await clientService.subscription.redeem(code);
      dropPromo();
      if (res.plan) celebratePlan(res.plan);
      setDone({ text: promoDoneText(t, res, language === 'en' ? 'en-US' : language === 'uz' ? 'uz-UZ' : 'ru-RU') });
    } catch (err) {
      if (err?.response?.data?.reason === 'atBooking') {
        savePromo(code, { booking: true }); // подставится в окне записи
        setDone({ text: t('promoLink.atBooking'), booking: true });
      } else {
        if (err?.response?.status !== 429) dropPromo();
        setError(promoFailText(t, err));
      }
    } finally { setBusy(false); }
  };
  const go = (path) => (e) => { e?.preventDefault(); navigate(path); };

  return (
    <div className="login-page">
      <div className="login-lang"><LanguageSwitcher variant="dropdown" /></div>
      <AuthSide />
      <main className="login-sheet">
        <a className="login-logo" href="/" aria-label="eMaslaXat"><Logo height={32} /></a>
        <p className="promo-link-code">{code}</p>
        {!isAuthenticated ? (<>
          <h1 className="login-title">{t('promoLink.saved', { code })}</h1>
          <p className="login-hint">{t('promoLink.savedHint')}</p>
          <button type="button" className="login-submit" onClick={go('/register')}>{t('promoLink.register')}</button>
          <p className="login-foot"><a href="/login" onClick={go('/login')}>{t('promoLink.login')}</a></p>
        </>) : done ? (<>
          <h1 className="login-title" role="status">{done.text}</h1>
          {done.booking && role === 'client'
            ? <button type="button" className="login-submit" onClick={go('/lawyers')}>{t('promoLink.findLawyer')}</button>
            : <button type="button" className="login-submit" onClick={go(HOME[role] || '/start')}>{t('promoLink.toCabinet')}</button>}
        </>) : (<>
          <h1 className="login-title">{t('promoLink.askApply', { code })}</h1>
          {error && <p role="alert" className="login-error">{error}</p>}
          <button type="button" className="login-submit" onClick={apply} disabled={busy || !code}>
            {busy ? <CircularProgress size={20} sx={{ color: 'inherit' }} /> : t('promoLink.apply')}
          </button>
          <p className="login-foot"><a href={HOME[role] || '/start'} onClick={(e) => { dropPromo(); go(HOME[role] || '/start')(e); }}>{t('promoLink.later')}</a></p>
        </>)}
      </main>
    </div>
  );
};

export default PromoLinkPage;
