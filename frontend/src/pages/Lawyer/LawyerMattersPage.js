import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import MatterCard, { OUTCOMES } from '../../components/Matters/MatterCard';
import DesktopHint from '../../components/Matters/DesktopHint';
import TermsFields, { Field, TermsTotal } from '../../components/Matters/TermsFields';
import { errorText, field, matterFormat, text2 } from '../../components/Matters/matterUi';
import { card, ghostBtn, goldBtn } from '../../components/Client/caseUi';
import { SkeletonLine } from '../../components/UI/Skeleton';
import matterService from '../../services/matterService';
import { caseTitleFrom } from '../AI/aiFormat';
import { useTranslation } from '../../i18n';

const ORDER = { active: 0, offered: 1, closed: 2, declined: 3 };

// Подсказка по именам: решает юрист, поэтому предупреждение не мешает отправить предложение
const ConflictNote = ({ data }) => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  if (!data) return null;
  if (!data.hits.length) return <p style={{ ...text2, fontSize: 13 }}>{t('matters.conflictClear', { n: data.checked })}</p>;
  return (
    <div role="alert" style={{ padding: '14px 16px', border: '1px solid var(--warning)', borderRadius: 'var(--radius)' }}>
      <p style={{ margin: '0 0 6px', fontSize: 15, fontWeight: 500, color: 'var(--text)' }}>{t('matters.conflictTitle')}</p>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, lineHeight: 1.6, color: 'var(--text)' }}>
        {data.hits.map((h) => <li key={h.kind + h.name}>{t(`matters.conflict_${h.kind}`, { name: h.name })}{h.date && ` (${f.day(h.date)})`}</li>)}
      </ul>
      <p style={{ ...text2, marginTop: 8, fontSize: 13 }}>{t('matters.conflictNote')}</p>
    </div>
  );
};

// Название — первая фраза вопроса, чтобы строка в меню читалась
const titleOf = (clients, id) => caseTitleFrom(clients.find((c) => c.consultationId === id)?.question);

const NewMatter = ({ clients, rate, start = '', onDone, onCancel }) => {
  const { t } = useTranslation();
  const [form, setForm] = useState({ consultationId: start, title: titleOf(clients, start), scope: '', rate, hoursFrom: 2, hoursTo: 5 });
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const { data } = useQuery(['offer-forecast', form.consultationId], () => matterService.forecast({ consultationId: form.consultationId }), {
    enabled: Boolean(form.consultationId),
    onSuccess: ({ forecast }) => forecast && set({ hoursFrom: forecast.hoursFrom, hoursTo: forecast.hoursTo }),
  });
  const offer = useMutation(() => matterService.offer({ ...form, hoursFrom: Number(form.hoursFrom), hoursTo: Number(form.hoursTo) }), {
    onSuccess: () => { toast.success(t('matters.offerSent')); onDone(); }, onError: (err) => toast.error(errorText(err, t)),
  });
  const [opponent, setOpponent] = useState('');
  const [asked, setAsked] = useState('');
  const { data: conflict } = useQuery(['conflicts', form.consultationId, asked], () => matterService.conflicts({ consultationId: form.consultationId || undefined, name: asked || undefined }), {
    enabled: Boolean(form.consultationId || asked), keepPreviousData: true,
  });
  const pick = (consultationId) => set({ consultationId, title: titleOf(clients, consultationId) });
  const plan = data?.forecast;

  return (
    <form onSubmit={(e) => { e.preventDefault(); offer.mutate(); }} style={{ ...card, padding: 'clamp(18px, 3vw, 28px)', marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 18 }}>
      <Field label={t('matters.client')}>
        <select style={field} value={form.consultationId} onChange={(e) => pick(e.target.value)} required>
          <option value="" disabled>{t('matters.pickClient')}</option>
          {clients.map((c) => <option key={c.consultationId} value={c.consultationId}>{c.client?.name}: {c.question.slice(0, 70)}</option>)}
        </select>
      </Field>
      <Field label={t('matters.opponent')}>
        <span style={{ display: 'flex', gap: 10 }}>
          <input style={{ ...field, flex: 1, minWidth: 0 }} value={opponent} maxLength={120} placeholder={t('matters.opponentHint')} onChange={(e) => setOpponent(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setAsked(opponent.trim()); } }} />
          <button type="button" onClick={() => setAsked(opponent.trim())} style={ghostBtn}>{t('matters.conflictCheck')}</button>
        </span>
      </Field>
      <div style={{ flex: '1 1 100%', minWidth: 0 }} aria-live="polite"><ConflictNote data={conflict} /></div>
      <TermsFields form={form} set={set} />
      <div style={{ flex: '1 1 100%' }}>
        {plan && <p style={text2}>{plan.basis === 'similar' ? t('matters.basisSimilar', { n: plan.similar }) : t('matters.basisAi')}</p>}
        <TermsTotal form={form} />
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
          <button type="submit" disabled={offer.isLoading} style={goldBtn}>{t('matters.sendOffer')}</button>
          <button type="button" onClick={onCancel} style={ghostBtn}>{t('common.cancel')}</button>
        </div>
      </div>
    </form>
  );
};

const LawyerMattersPage = () => {
  const { t } = useTranslation();
  const cache = useQueryClient();
  const [creating, setCreating] = useState(false);
  const { data: list, isError, refetch } = useQuery(['matters', undefined], () => matterService.list(), { staleTime: 0 });
  const { data: source } = useQuery('matter-clients', matterService.clients);
  const clients = source?.clients || [];
  // со встречи приходят с уже выбранным клиентом
  const start = useLocation().state?.consultationId;
  const picked = clients.some((c) => c.consultationId === start) ? start : undefined;
  useEffect(() => { if (picked) setCreating(true); }, [picked]);
  const closed = (list || []).filter((m) => m.status === 'closed' && m.acceptedAt);
  const results = OUTCOMES.map((o) => [o, closed.filter((m) => m.outcome === o).length]).filter(([, n]) => n);
  const sorted = [...(list || [])].sort((a, b) => Boolean(b.running) - Boolean(a.running) || ORDER[a.status] - ORDER[b.status]);

  return (
    <GlassShell active="/lawyer/matters" title={t('matters.pageTitle')} subtitle={t('matters.pageSubtitle')} role="lawyer">
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        {creating
          ? <NewMatter clients={clients} rate={source.rate} start={picked} onCancel={() => setCreating(false)} onDone={() => { setCreating(false); cache.invalidateQueries('matters'); }} />
          : clients.length > 0 && <button type="button" onClick={() => setCreating(true)} style={{ ...goldBtn, marginBottom: 16 }}>{t('matters.newMatter')}</button>}
        {!list && !isError && <section style={{ ...card, padding: 26 }}><SkeletonLine width="50%" height={18} /><SkeletonLine style={{ marginTop: 16 }} /></section>}
        {isError && <section role="alert" style={{ ...card, padding: 26 }}><p style={{ ...text2, marginBottom: 14 }}>{t('matters.error')}</p><button type="button" onClick={() => refetch()} style={ghostBtn}>{t('cases.retry')}</button></section>}
        {list && !list.length && !creating && (
          <section style={{ ...card, padding: 'clamp(20px, 4vw, 34px)' }}>
            <h2 style={{ margin: '0 0 8px', fontSize: 20, fontWeight: 400, color: 'var(--text)' }}>{t('matters.emptyTitle')}</h2>
            <p style={text2}>{t(clients.length ? 'matters.emptyHint' : 'matters.emptyNoClients')}</p>
          </section>
        )}
        {results.length > 0 && (
          <p style={{ ...text2, margin: '0 0 16px' }}>
            {t('matters.outcomeSummary', { n: closed.length })}: {results.map(([o, n]) => `${t(`matters.outcome_${o}`).toLowerCase()} ${n}`).join(' · ')}
          </p>
        )}
        {sorted.map((m) => <MatterCard key={m.id} matter={m} role="lawyer" fold />)}
        <DesktopHint show={sorted.some((m) => m.status === 'active')} />
      </div>
    </GlassShell>
  );
};

export default LawyerMattersPage;
