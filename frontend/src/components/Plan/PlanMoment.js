import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from 'react-query';
import { useSelector } from 'react-redux';
import { clientSubscriptionService } from '../../services/clientService';
import { useTranslation } from '../../i18n';
import Logo from '../Brand/Logo';
import { buzz } from '../../utils/haptics';
import { isNative } from '../../utils/native';
import './plan.css';

const PAID = ['basic', 'pro'];
// консультаций не обещаем: план по промокоду или от админа их не даёт (решение владельца 21.12)
const PERKS = { basic: ['perkUnlimited', 'perkDocs'], pro: ['perkUnlimited', 'perkDocs'] }; // «приоритет» не обещаем: на сервере его нет

/** Тариф вошедшего клиента: { plan, expiresAt } или null. Один запрос на всё приложение. */
export const usePlan = () => {
  const { user, role } = useSelector((s) => s.auth);
  const on = Boolean(user?.id) && (role === 'client' || role === 'lawyer');
  const { data } = useQuery(['plan', user?.id], clientSubscriptionService.getMy, { enabled: on, staleTime: 60000, refetchOnWindowFocus: true });
  return on ? data : null;
};

/** Бейдж тарифа у имени: «Про» / «Базовый»; на бесплатном — ничего. */
export const PlanBadge = () => {
  const { t } = useTranslation();
  const plan = usePlan()?.plan;
  if (!PAID.includes(plan)) return null;
  return <span className={`plan-badge plan-${plan}`}>{t(`aiLimit.plan_${plan}`)}</span>;
};

/** Показать заставку сразу (после промокода, не дожидаясь опроса). */
export const celebratePlan = (plan) => window.dispatchEvent(new CustomEvent('plan:new', { detail: plan }));

/**
 * Момент покупки: бесплатный → платный — заставка на весь экран, как при запуске приложения.
 * Срабатывает от любой причины (оплата, промокод, выдал админ): сравниваем с тарифом, который человек уже видел.
 * Пропустить — кнопкой, Esc или кликом; при уменьшении движения — только спокойное появление.
 * Заодно ставит data-plan на <html>: у Про свой акцентный цвет во всём кабинете.
 */
const PlanMoment = () => {
  const { t, language } = useTranslation();
  const userId = useSelector((s) => s.auth.user?.id);
  const sub = usePlan();
  const plan = sub?.plan;
  const [show, setShow] = useState(null);
  const btn = useRef(null);

  useEffect(() => {
    document.documentElement.dataset.plan = PAID.includes(plan) ? plan : 'free';
    if (!plan || !userId) return;
    const key = `plan-seen:${userId}`;
    const seen = localStorage.getItem(key);
    if (seen && !PAID.includes(seen) && PAID.includes(plan)) setShow(plan);
    localStorage.setItem(key, plan);
  }, [plan, userId]);

  useEffect(() => {
    const on = (e) => { if (PAID.includes(e.detail)) { setShow(e.detail); if (userId) localStorage.setItem(`plan-seen:${userId}`, e.detail); } };
    window.addEventListener('plan:new', on);
    return () => window.removeEventListener('plan:new', on);
  }, [userId]);

  useEffect(() => {
    if (!show) return undefined;
    if (isNative()) buzz('success'); // только в приложении: сайт не меняем
    btn.current?.focus();
    const key = (e) => { if (e.key === 'Escape') setShow(null); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [show]);

  if (!show) return null;
  const name = t(`aiLimit.plan_${show}`);
  return (
    <div className={`plan-moment plan-${show}`} role="dialog" aria-modal="true" aria-label={t('planMoment.title', { plan: name })} onClick={(e) => { if (e.target === e.currentTarget) setShow(null); }}>
      <button type="button" className="plan-skip" onClick={() => setShow(null)}>{t('planMoment.skip')}</button>
      <div className="plan-stage">
        <div className="plan-mark" aria-hidden="true"><span className="plan-ring" /><Logo markOnly height={64} /></div>
        <p className="plan-kick">{t('planMoment.kick')}</p>
        <h2>{t('planMoment.title', { plan: name })}</h2>
        {sub?.expiresAt && <p className="plan-until">{t('account.until', { date: new Date(sub.expiresAt).toLocaleDateString(language, { day: 'numeric', month: 'long', year: 'numeric' }) })}</p>}
        <ul>{PERKS[show].map((k, i) => <li key={k} style={{ '--i': i }}>{t(`aiLimit.${k}`)}</li>)}</ul>
        <button ref={btn} type="button" className="console-btn primary" onClick={() => setShow(null)}>{t('planMoment.go')}</button>
      </div>
    </div>
  );
};

export default PlanMoment;
