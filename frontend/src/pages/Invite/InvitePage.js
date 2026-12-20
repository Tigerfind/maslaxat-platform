import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useMutation, useQuery } from 'react-query';
import { toast } from 'react-toastify';
import Logo, { meetLogo } from '../../components/Brand/Logo';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import { errorText, field, matterFormat } from '../../components/Matters/matterUi';
import { ghostBtn, goldBtn } from '../../components/Client/caseUi';
import { SkeletonLine } from '../../components/UI/Skeleton';
import clientService from '../../services/clientService';
import matterService from '../../services/matterService';
import useCabinetLook from '../../hooks/useCabinetLook';
import { openStage } from '../../utils/clientStage';
import { keepInvite, dropInvite } from '../../utils/pendingInvite';
import { tellNews } from '../../utils/news';
import { useTranslation } from '../../i18n';
import './invite.css';

/** Что клиент видит по ссылке юриста: кто зовёт, за что и на каких условиях. Видно до входа, согласие — после. */
const InvitePage = () => {
  const { token } = useParams();
  const navigate = useNavigate();
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  useCabinetLook();
  const { isAuthenticated, role } = useSelector((s) => s.auth);
  const client = isAuthenticated && role === 'client';
  const [caseId, setCaseId] = useState('');
  useEffect(() => { if (isAuthenticated) dropInvite(); }, [isAuthenticated]); // вернулся после входа — помнить больше не нужно
  const { data, error, isLoading, refetch } = useQuery(['invite', token], () => matterService.seeInvite(token), { retry: false, staleTime: 0 });
  const { data: own } = useQuery('invite-cases', () => clientService.cabinet.getCases({ limit: 50 }), { enabled: client });
  const accept = useMutation(() => matterService.acceptInvite(token, caseId), {
    onSuccess: ({ caseId: id }) => { openStage('case'); openStage('lawyer'); tellNews(); meetLogo(); toast.success(t('invite.done')); navigate(`/cases/${id}`, { replace: true }); },
    onError: (err) => { toast.error(errorText(err, t)); if (err.response?.status === 410) refetch(); },
  });
  const enter = (path) => { keepInvite(token); navigate(path); };
  const status = error?.response?.status;
  const l = data?.lawyer;

  return (
    <main className="inv">
      <header><button type="button" className="menu-home" onClick={() => navigate('/')} aria-label={t('invite.home')}><Logo height={30} /></button><LanguageSwitcher variant="dropdown" /></header>
      <article className="inv-sheet" aria-busy={isLoading}>
        {isLoading && <><SkeletonLine width="40%" height={18} /><SkeletonLine width="75%" height={30} style={{ marginTop: 18 }} /><SkeletonLine style={{ marginTop: 22 }} /></>}
        {error && <div role="alert">
          <h1>{t(status === 410 ? 'invite.closed' : status === 404 ? 'invite.missing' : 'matters.error')}</h1>
          {[410, 404].includes(status) && <p>{t(status === 410 ? 'invite.closedHint' : 'invite.missingHint')}</p>}
          <button type="button" style={{ ...ghostBtn, marginTop: 18 }} onClick={() => ([410, 404].includes(status) ? navigate('/') : refetch())}>{t([410, 404].includes(status) ? 'invite.home' : 'cases.retry')}</button>
        </div>}
        {data && <>
          <p className="inv-who"><b>{l.name}</b> {t('invite.offers')}</p>
          <h1>{data.title}</h1>
          <p className="inv-about">{[l.specialization, l.experience > 0 && t('invite.exp', { n: l.experience }), l.reviewsCount > 0 && `★ ${Number(l.rating).toFixed(1)}`, l.verified && t('invite.verified')].filter(Boolean).join(' · ')}</p>
          {data.scope && <><h2>{t('invite.scope')}</h2><p className="inv-scope">{data.scope}</p></>}
          <p className="inv-rate">{t('invite.rate', { sum: f.money(data.rate) })}</p>
          <p>{t('invite.cap', { n: data.hoursTo })}. {t('invite.total', { range: f.range(f.number(data.hoursFrom * data.rate), f.number(data.hoursTo * data.rate)) })}.</p>
          <ul>{['keep1', 'keep2', 'keep3'].map((k) => <li key={k}>{t(`invite.${k}`)}</li>)}</ul>
          {client && <form onSubmit={(e) => { e.preventDefault(); accept.mutate(); }}>
            {own?.cases?.length > 0 && <label>{t('invite.which')}
              <select value={caseId} onChange={(e) => setCaseId(e.target.value)} style={field}>
                <option value="">{t('invite.newCase')}</option>
                {own.cases.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select></label>}
            <button type="submit" style={goldBtn} disabled={accept.isLoading}>{t('invite.accept')}</button>
          </form>}
          {!isAuthenticated && <div className="inv-acts">
            <button type="button" style={goldBtn} onClick={() => enter('/login')}>{t('invite.login')}</button>
            <button type="button" style={ghostBtn} onClick={() => enter('/register')}>{t('invite.register')}</button>
          </div>}
          {isAuthenticated && !client && <p role="note" className="inv-note">{t('invite.asLawyer')}</p>}
        </>}
      </article>
    </main>
  );
};

export default InvitePage;
