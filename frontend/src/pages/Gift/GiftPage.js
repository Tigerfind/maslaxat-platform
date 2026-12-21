import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import Logo from '../../components/Brand/Logo';
import { PLANS } from '../../components/AILimitUpsell';
import { celebratePlan } from '../../components/Plan/PlanMoment';
import { savePromo, dropPromo, promoFailText } from '../../utils/pendingPromo';
import { rememberPath } from '../../utils/returnPath';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import './gift.css';

const MONTHS = [1, 3, 12];

/** Открытка подарка: то, что увидит получатель. Одна и та же на странице дарителя (превью) и получателя. */
export const GiftCard = ({ plan, months, from, to, note, children }) => {
  const { t } = useTranslation();
  return (
    <article className="gift-card" data-plan={plan}>
      <div className="gift-seal" aria-hidden="true"><Logo markOnly height={34} /></div>
      <p className="gift-to">{to ? t('gift.cardTo', { name: to }) : t('gift.cardToAny')}</p>
      <h3>{months ? t('gift.cardTitle', { from: from || t('gift.someone'), plan: t(`aiLimit.plan_${plan}`), n: months }) : t('gift.cardOpen')}</h3>
      {note && <blockquote>{note}</blockquote>}
      {children}
    </article>
  );
};

/** «Подарить подписку»: тариф, срок, кому, пара слов — и живое превью открытки рядом. */
export const GiftPage = () => {
  const { t } = useTranslation();
  const me = useSelector((s) => s.auth.user);
  const [plan, setPlan] = useState('pro');
  const [months, setMonths] = useState(3);
  const [to, setTo] = useState('');
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const price = PLANS.find((p) => p.key === plan).price * months;
  const money = (n) => `${Math.round(n).toLocaleString('ru-RU')} ${t('gift.cur')}`;

  const pay = async () => {
    setBusy(true);
    try {
      // shortcut: сервера подарков ещё нет — ждём POST /subscriptions/gift → { code } после оплаты (см. отчёт куратора)
      const { data } = await api.post('/subscriptions/gift', { plan, months, recipientName: to.trim(), recipientEmail: email.trim(), note: note.trim() });
      setLink(`${window.location.origin}/gift/${data.code}`);
    } catch (err) {
      if ([404, 501].includes(err?.response?.status)) toast.info(t('gift.soon'));
      else toast.error(err?.response?.data?.error || t('common.error'));
    } finally { setBusy(false); }
  };

  return (
    <GlassShell active="/profile" title={t('gift.title')} subtitle={t('gift.sub')}>
      <div className="gift-page">
        <form className="gift-form" onSubmit={(e) => { e.preventDefault(); pay(); }}>
          <fieldset>
            <legend>{t('gift.plan')}</legend>
            <div className="gift-pick">{PLANS.map((p) => (
              <button key={p.key} type="button" aria-pressed={plan === p.key} onClick={() => setPlan(p.key)}>
                <b>{t(`aiLimit.plan_${p.key}`)}</b><span>{money(p.price)} {t('aiLimit.perMonth')}</span>
              </button>
            ))}</div>
          </fieldset>
          <fieldset>
            <legend>{t('gift.months')}</legend>
            <div className="gift-pick gift-pick-row">{MONTHS.map((m) => (
              <button key={m} type="button" aria-pressed={months === m} onClick={() => setMonths(m)}>{t('gift.monthsN', { n: m })}</button>
            ))}</div>
          </fieldset>
          <label>{t('gift.to')}<input value={to} maxLength={60} onChange={(e) => setTo(e.target.value)} placeholder={t('gift.toPh')} /></label>
          <label>{t('gift.email')}<input type="email" value={email} maxLength={120} onChange={(e) => setEmail(e.target.value)} placeholder="name@mail.uz" /><small>{t('gift.emailNote')}</small></label>
          <label>{t('gift.note')}<textarea rows={3} value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={t('gift.notePh')} /><small>{note.length} / 300</small></label>
          <div className="gift-pay">
            <p><span>{t('gift.total')}</span><b>{money(price)}</b></p>
            <button type="submit" className="console-btn primary" disabled={busy}>{busy ? '…' : t('gift.pay')}</button>
          </div>
          <ol className="gift-how">{[1, 2, 3].map((n) => <li key={n}>{t(`gift.how${n}`)}</li>)}</ol>
        </form>
        <aside className="gift-preview" aria-label={t('gift.preview')}>
          <p className="gift-preview-l">{t('gift.preview')}</p>
          <GiftCard plan={plan} months={months} from={me?.name?.split(' ')[0]} to={to.trim()} note={note.trim()}>
            {link ? (
              <div className="gift-link"><input readOnly value={link} onFocus={(e) => e.target.select()} aria-label={t('gift.linkAria')} />
                <button type="button" className="console-btn primary" onClick={() => navigator.clipboard?.writeText(link).then(() => toast.success(t('gift.copied')))}>{t('gift.copy')}</button></div>
            ) : <span className="gift-fake-btn">{t('gift.take')}</span>}
          </GiftCard>
        </aside>
      </div>
    </GlassShell>
  );
};

/** /gift/:code — получатель открывает подарок и включает тариф одним нажатием. */
export const GiftRedeemPage = () => {
  const { t } = useTranslation();
  const { code } = useParams();
  const navigate = useNavigate();
  const signedIn = useSelector((s) => s.auth.isAuthenticated);
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');
  const take = async () => {
    // После входа любым способом код ждёт строкой «Код … ждёт», а вход по почте вернёт сюда же
    if (!signedIn) { savePromo(code); rememberPath(`/gift/${code}`); navigate('/login'); return; }
    setState('busy'); setError('');
    try {
      const { data } = await api.post('/subscriptions/redeem', { code });
      setState('done');
      dropPromo();
      if (data?.plan) celebratePlan(data.plan);
    } catch (err) {
      const s = err?.response?.status;
      setError(s === 429 ? t('gift.errTooMany') : promoFailText(t, err));
      setState('idle');
    }
  };
  return (
    <GlassShell active="/profile" title={t('gift.openTitle')}>
      <div className="gift-page gift-open">
        <GiftCard plan="pro" to="" note="">
          {state === 'done' ? <button type="button" className="console-btn primary" onClick={() => navigate('/ai-chat')}>{t('gift.start')}</button>
            : <button type="button" className="console-btn primary" disabled={state === 'busy'} onClick={take}>{state === 'busy' ? '…' : t('gift.take')}</button>}
          {error && <p role="alert" className="gift-err">{error}</p>}
        </GiftCard>
      </div>
    </GlassShell>
  );
};

export default GiftPage;
