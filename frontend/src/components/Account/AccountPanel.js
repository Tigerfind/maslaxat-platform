import React, { useCallback, useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import api from '../../services/api';
import { logout } from '../../store/slices/authSlice';
import { useTranslation } from '../../i18n';
import { toast } from 'react-toastify';
import Icon from '../UI/Icon';
import { isNative, publicOrigin } from '../../utils/native';
import AILimitUpsell, { plansAbove } from '../AILimitUpsell';
import './account.css';

/** Остаток ромбами на нити: пустые — потрачено, закрашенные — осталось. Больше восьми ромбами не сосчитать — только слова. */
const Left = ({ n, of }) => of <= 8 && <span className="acc-left" aria-hidden="true">{Array.from({ length: of }, (_, i) => <i key={i} data-on={i < n || undefined} />)}</span>;

/** Выход — последней строкой страницы */
export const LogoutRow = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  return <button type="button" className="acc-row out" onClick={() => { dispatch(logout()); navigate('/login'); }}><span>{t('account.out')}</span></button>;
};

/** «Пригласить друга»: системное окно «Поделиться», где его нет — ссылка в буфер.
 * shortcut: без реферального кода и наград — условия решит владелец; тогда добавить ?ref= и учёт на сервере */
export const InviteFriendRow = () => {
  const { t } = useTranslation();
  const share = async () => {
    const data = { title: 'eMaslaXat', text: t('account.inviteText'), url: `${publicOrigin()}/` };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(`${data.text} ${data.url}`); toast.success(t('account.inviteCopied')); }
    } catch (e) { if (e?.name !== 'AbortError') toast.error(t('account.inviteFail')); }
  };
  return <button type="button" className="acc-row" onClick={share}><span>{t('account.invite')}</span><Icon name="chevron" size={18} /></button>;
};

/** Подписка, остаток и деньги — первым на странице профиля, у клиента и у юриста. */
const AccountPanel = ({ role, id }) => {
  const { t, language } = useTranslation();
  const [sub, setSub] = useState(null); // null — грузится, false — не вышло
  const [plans, setPlans] = useState(false);
  const load = useCallback(() => { setSub(null); api.get('/subscriptions/my').then((r) => setSub(r.data)).catch(() => setSub(false)); }, []);
  useEffect(load, [load]);
  const asks = sub && sub.aiLimit ? Math.max(0, sub.aiLimit - sub.aiUsedToday) : 0;
  // На план дешевле не зовём: сервер считает срок с сегодняшнего дня, и оплаченный остаток сгорел бы
  const more = sub && plansAbove(sub.plan, role).length > 0;
  const paid = sub && sub.plan !== 'free';
  const until = paid && sub.expiresAt && new Date(sub.expiresAt).toLocaleDateString(language, { day: 'numeric', month: 'long' });
  const rows = role === 'lawyer'
    ? [['/lawyer/analytics', 'earned'], [`/lawyers/${id}`, 'look'], ['/settings', 'settings']]
    : [['/payments', 'pays'], ...(isNative() ? [] : [['/gift', 'gift']]), ['/settings', 'settings']];
  return (
    <section className="acc" aria-label={t('account.plan')} aria-busy={sub === null}>
      {sub === false ? <button type="button" className="acc-row" onClick={load}><span>{t('account.retry')}</span></button> : <>
        <button type="button" className="acc-row" disabled={!more} onClick={() => setPlans(true)}>
          <span>{t('account.plan')}</span><b>{sub && (paid ? t(`aiLimit.plan_${sub.plan}`) : t('account.free'))}{until && <small>{t('account.until', { date: until })}</small>}</b>{more && <em>{t('account.change')}</em>}
        </button>
        <div className="acc-row">
          <span>{t('account.asks')}</span>
          {sub && (sub.aiLimit ? <><b>{t('account.left', { n: asks, of: sub.aiLimit })}</b><Left n={asks} of={sub.aiLimit} /></> : <b>{t('account.noLimit')}</b>)}
        </div>
        {sub?.aiLimit && sub.aiBonus > 0 && <div className="acc-row"><span /><b>{t('promoLink.bonus', { n: sub.aiBonus })}</b></div>}
        {role === 'client' && sub?.consultationsPerMonth > 0 && (
          <div className="acc-row"><span>{t('account.meets')}</span><b>{t('account.left', { n: sub.consultationsLeft, of: sub.consultationsPerMonth })}</b><Left n={sub.consultationsLeft} of={sub.consultationsPerMonth} /></div>
        )}
      </>}
      {rows.map(([to, name]) => <Link key={to} className="acc-row" to={to}><span>{t(`account.${name}`)}</span><Icon name="chevron" size={18} /></Link>)}
      {role === 'client' && <InviteFriendRow />}
      <AILimitUpsell open={plans} onClose={() => setPlans(false)} onUpgraded={load} current={sub?.plan} role={role} title={t('account.plan')} />
    </section>
  );
};

export default AccountPanel;
