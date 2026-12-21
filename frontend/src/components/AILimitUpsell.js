import React, { useState } from 'react';
import { Dialog } from '@mui/material';
import { toast } from 'react-toastify';
import clientService from '../services/clientService';
import { useTranslation } from '../i18n';
import Icon from './UI/Icon';
import { promoDoneText, promoFailText } from '../utils/pendingPromo';
import { celebratePlan } from './Plan/PlanMoment';
import { isNative } from '../utils/native';
import './Account/account.css';

// Юристу консультации по подписке не положены, поэтому у него один платный вариант
export const PLANS = [
  { key: 'basic', price: 99000, perks: ['perkUnlimited', 'perkBasicConsult', 'perkDocs'] },
  { key: 'pro', price: 299000, perks: ['perkUnlimited', 'perkProConsult', 'perkPriority', 'perkDocs'] },
];

/** Купить подписку внутри приложения из магазина можно только через покупки App Store и Google Play — их нет, поэтому в приложении тариф только показываем */
export const canBuyPlan = () => !isNative();

export const plansAbove = (current, role) => {
  if (!canBuyPlan()) return [];
  const all = role === 'lawyer' ? PLANS.slice(0, 1) : PLANS;
  return all.slice(all.findIndex((p) => p.key === current) + 1).filter(() => role !== 'lawyer' || current !== 'pro');
};

/** Выбор подписки. Открывается, когда кончились бесплатные вопросы (429), и из профиля — тогда со своим title и current. */
const AILimitUpsell = ({ open, onClose, onUpgraded, title, current, role = 'client' }) => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const plans = plansAbove(current, role);
  const [picked, setPicked] = useState(null);
  const plan = plans.find((p) => p.key === picked) || plans[0];
  const [code, setCode] = useState(null); // null — поле скрыто за ссылкой «Есть промокод»

  const redeem = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await clientService.subscription.redeem(code);
      toast.success(promoDoneText(t, res));
      if (res.plan) celebratePlan(res.plan);
      onUpgraded?.(res.plan || current);
      setCode(null);
      onClose?.();
    } catch (err) {
      toast.error(err?.response?.data?.reason === 'atBooking' ? t('promoLink.atBooking') : promoFailText(t, err));
    } finally {
      setBusy(false);
    }
  };

  const upgrade = async () => {
    setBusy(true);
    try {
      const res = await clientService.subscription.upgrade(plan.key);
      toast.success(res.message || t('aiLimit.success'));
      onUpgraded?.(plan.key);
      onClose?.();
    } catch (err) {
      if (err?.response?.status === 501) toast.info(t('aiLimit.paymeSoon'));
      else toast.error(err?.response?.data?.error || t('aiLimit.error'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(open)} onClose={onClose} slotProps={{ backdrop: { className: 'aip-dim' } }} PaperProps={{ className: 'sub', 'aria-labelledby': 'sub-title' }}>
      <header><h2 id="sub-title">{title || t('aiLimit.title')}</h2><button type="button" onClick={onClose} aria-label={t('common.close')}><Icon name="close" size={20} /></button></header>
      {!title && <p>{t(plans.length ? 'aiLimit.subtitle' : 'aiLimit.storeNote')}</p>}
      {plans.length > 0 && <div role="radiogroup" aria-labelledby="sub-title">
        {plans.map((p) => (
          <button key={p.key} type="button" role="radio" aria-checked={p === plan} className="sub-plan" onClick={() => setPicked(p.key)}>
            <b>{t(`aiLimit.plan_${p.key}`)}<i style={{ fontStyle: 'normal' }}>{p.price.toLocaleString('ru-RU')} {t('booking.sum')} {t('account.month')}</i></b>
            <span>{p.perks.filter((k) => role !== 'lawyer' || !/Consult/.test(k)).map((k) => t(`aiLimit.${k}`)).join('. ')}</span>
          </button>
        ))}
      </div>}
      {plan && <button type="button" className="sub-go" disabled={busy} onClick={upgrade}>{busy ? t('aiLimit.processing') : t('account.pick', { name: t(`aiLimit.plan_${plan.key}`) })}</button>}
      {/* в приложении из магазина свои коды на цифровую подписку запрещены (App Store 3.1.1) */}
      {!isNative() && (code === null ? (
        <button type="button" className="sub-promo-ask" onClick={() => setCode('')}>{t('aiLimit.promoAsk')}</button>
      ) : (
        <form className="sub-promo" onSubmit={redeem}>
          <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label={t('aiLimit.promoField')} placeholder={t('aiLimit.promoField')} autoFocus autoCapitalize="characters" autoComplete="off" spellCheck={false} />
          <button type="submit" disabled={busy || !code.trim()}>{t('aiLimit.promoApply')}</button>
        </form>
      ))}
      {!title && plans.length > 0 && <small>{t('aiLimit.resetHint')}</small>}
    </Dialog>
  );
};

export default AILimitUpsell;
