import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useQuery } from 'react-query';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import { ghostBtn } from '../../components/Client/caseUi';
import { field, matterFormat, text2 } from '../../components/Matters/matterUi';
import Logo from '../../components/Brand/Logo';
import api from '../../services/api';
import matterService from '../../services/matterService';
import { FEE_EDITION, FEE_LAW_URL, FEE_PERCENT, courtFee } from './calcMath';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import useCabinetLook from '../../hooks/useCabinetLook';

const COURTS = ['civil', 'economic', 'admin'];
const LIMIT_KINDS = ['general', 'laborReinstate', 'laborOther', 'laborDamage', 'cargo', 'harm', 'family'];
const label = { display: 'block', marginBottom: 6, fontSize: 14, color: 'var(--text2)' };
const check = { display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15, color: 'var(--text)', cursor: 'pointer' };
const SERIF = 'var(--font-serif, var(--serif, ui-serif, Georgia, serif))';
const big = { margin: 0, fontFamily: SERIF, fontSize: 20, fontWeight: 600, lineHeight: 1.3, color: 'var(--text)', fontVariantNumeric: 'tabular-nums' };
const huge = { fontSize: 'clamp(26px, 6vw, 34px)', lineHeight: 1.15, overflowWrap: 'anywhere' };
const serifH = { margin: 0, fontFamily: SERIF, fontSize: 21, fontWeight: 600, lineHeight: 1.25, color: 'var(--text)' };
const KINDS = ['fee', 'appeal', 'lim', 'brv'];
// Стекло сайта: на кремовом белая кромка не видна, поэтому кромка --border-strong
const TOOLS_CSS = `
.tools-glass { background: color-mix(in srgb, var(--surface) 70%, transparent); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); border: 1px solid var(--border-strong); border-radius: 14px; padding: clamp(18px, 3vw, 26px); margin-bottom: 16px; }
.tools-kinds { display: flex; flex-wrap: wrap; gap: 8px; }
.tools-kinds button, .tools-chip { min-height: 40px; padding: 8px 14px; border: 1px solid var(--border-strong); border-radius: 999px; background: transparent; color: var(--text); font: inherit; font-size: 14px; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
.tools-kinds button[aria-pressed="true"], .tools-chip[aria-checked="true"], .tools-chip[aria-current="page"] { background: var(--accent); border-color: var(--accent); color: var(--on-accent, #fff); }
.tools-kinds button:focus-visible, .tools-chip:focus-visible, .tools-row:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.tools-rows { padding: 0 clamp(18px, 3vw, 26px); }
.tools-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 18px 0; color: inherit; text-decoration: none; }
.tools-row + .tools-row { border-top: 1px solid var(--border); }
.tools-row:hover .tools-go { transform: translateX(3px); }
.tools-go { flex-shrink: 0; font-size: 20px; color: var(--accent-dark); transition: transform .15s; }
.tools-result { animation: toolsIn .18s ease-out; }
@keyframes toolsIn { from { opacity: .35; } to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .tools-result { animation: none; } .tools-go { transition: none; } }
.tools-chip { min-height: 36px; padding: 6px 12px; font-size: 13px; }
/* кабинет: калькулятор слева шире, три других инструмента столбцом справа — края экрана не пустуют */
.tools-desk { max-width: 760px; margin: 0 auto; }
@media (min-width: 1100px) {
  .tools-desk.hub { max-width: 1240px; display: grid; grid-template-columns: minmax(0, 1fr) 340px; grid-template-rows: auto 1fr; column-gap: 24px; align-items: start; }
  .tools-desk.hub > .tools-lead { grid-column: 1 / -1; }
  .tools-desk.hub > .tools-rows { position: sticky; top: 8px; }
  .tools-desk.hub .tools-row { position: relative; align-items: flex-start; padding: 20px 30px 20px 0; }
  .tools-desk.hub .tools-go { position: absolute; right: 0; top: 18px; }
}
@media (max-width: 520px) { .tools-out { text-align: left !important; flex-basis: 100% !important; } }
/* Телефон: без коробок на бумаге (один слой, а не стекло на стекле), разделы — строками сверху, виды и суды — одной лентой под палец */
@media (max-width: 600px) {
  .tools-desk { display: flex; flex-direction: column; }
  .tools-desk > .tools-lead { order: -2; }
  .tools-desk > .tools-rows { order: -1; margin-bottom: 28px; }
  .tools-row b { font-weight: 500 !important; }
  .tools-glass { background: none; -webkit-backdrop-filter: none; backdrop-filter: none; border: 0; border-radius: 0; padding: 0; margin-bottom: 24px; }
  .tools-rows { padding: 0; border-block: 1px solid var(--border); }
  .tools-row { min-height: 60px; padding: 12px 0; }
  .tools-row b { font-size: 17px !important; }
  .tools-row small { display: -webkit-box !important; -webkit-line-clamp: 1; -webkit-box-orient: vertical; overflow: hidden; }
  .tools-kinds, .tools-courts { flex-wrap: nowrap !important; overflow-x: auto; scrollbar-width: none; margin-inline: -16px; padding-inline: 16px; scroll-padding-inline: 16px; scroll-snap-type: x proximity; }
  .tools-kinds::-webkit-scrollbar, .tools-courts::-webkit-scrollbar { display: none; }
  .tools-kinds button, .tools-courts > * { flex: none; scroll-snap-align: start; }
  .tools-kinds button, .tools-courts > * { min-height: 44px; }
}
.tools-pane { animation: toolsIn .22s ease-out; }
@media (prefers-reduced-motion: reduce) { .tools-pane { animation: none; } }
`;
const todayIso = () => new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10); // календарь Ташкента

export const brvSum = (count, brv) => Math.round(Number(String(count).replace(',', '.')) * brv) || 0;

// Без входа: та же страница без кабинета, из поиска и с лендинга
const GuestFrame = ({ title, subtitle, children }) => {
  const { t } = useTranslation();
  useCabinetLook();
  return (
    <div style={{ minHeight: '100dvh', background: 'var(--shell-bg, var(--canvas))', padding: '0 max(16px, env(safe-area-inset-right)) 48px max(16px, env(safe-area-inset-left))' }}>
      <header style={{ maxWidth: 760, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '16px 0' }}>
        <Link to="/" aria-label={t('calc.guestHome')} style={{ display: 'flex' }}><Logo height={30} /></Link>
        <Link to="/login" style={{ ...ghostBtn, textDecoration: 'none' }}>{t('calc.guestLogin')}</Link>
      </header>
      <main style={{ maxWidth: 760, margin: '0 auto' }}>
        <h1 style={{ margin: '20px 0 4px', fontSize: 'clamp(24px, 5vw, 32px)', fontWeight: 600, lineHeight: 1.2, color: 'var(--text)' }}>{title}</h1>
        <p style={{ ...text2, marginBottom: 24, maxWidth: 620 }}>{subtitle}</p>
      </main>
      {children}
    </div>
  );
};

/** Калькуляторы: сроки обжалования решения суда, госпошлина и БРВ в сумах. Считает программа, не модель. */
const CalcPage = ({ role: asked = 'client' }) => {
  const { court: courtPage } = useParams(); // /calculator/civil — отдельная страница под вид суда
  const fixedCourt = COURTS.includes(courtPage) ? courtPage : null;
  const signedIn = useSelector((state) => state.auth.isAuthenticated);
  const role = asked === 'guest' && signedIn ? 'client' : asked; // вошедшему клиенту по публичной ссылке нужны его дела
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const [params] = useSearchParams();
  const [form, setForm] = useState({ court: fixedCourt || (COURTS.includes(params.get('court')) ? params.get('court') : 'civil'), decision: /^\d{4}-\d{2}-\d{2}$/.test(params.get('date') || '') ? params.get('date') : todayIso(), appealed: false, ruling: '', special: false });
  const [caseId, setCaseId] = useState(params.get('case') || '');
  const [saved, setSaved] = useState([]);
  const [count, setCount] = useState('1');
  const [matterId, setMatterId] = useState('');
  const [fee, setFee] = useState({ price: '', appeal: false });
  const [limit, setLimit] = useState({ kind: 'general', from: '' });
  // Из чата, дела и SEO-страниц приходят за сроком обжалования; остальным первой показываем госпошлину
  const [kind, setKind] = useState(() => (KINDS.includes(params.get('tool')) ? params.get('tool') : asked === 'guest' || ['date', 'court', 'case'].some((k) => params.get(k)) ? 'appeal' : 'fee'));
  const pageTitle = fixedCourt ? t(`calc.seoTitle_${fixedCourt}`) : t('calc.title');
  useEffect(() => {
    if (asked !== 'guest') return undefined;
    const meta = document.querySelector('meta[name="description"]');
    const before = [document.title, meta?.content];
    document.title = `${pageTitle} — eMaslaXat`;
    meta?.setAttribute('content', fixedCourt ? t(`calc.seoText_${fixedCourt}`) : t('calc.seoText'));
    return () => { [document.title] = before; meta?.setAttribute('content', before[1] || ''); };
  }, [asked, fixedCourt, pageTitle, t]);
  const set = (patch) => { setForm((s) => ({ ...s, ...patch })); setSaved([]); };

  const query = { court: form.court, decision: form.decision, ruling: form.appealed ? form.ruling : '', special: form.court === 'economic' && form.special ? '1' : '' };
  const ready = Boolean(form.decision) && (!form.appealed || Boolean(form.ruling));
  const terms = useQuery(['appeal-terms', query], async () => (await api.get('/laws/appeal-terms', { params: query })).data, { enabled: ready, retry: false, keepPreviousData: true, refetchOnWindowFocus: false });
  const brv = useQuery('brv', async () => (await api.get('/laws/brv')).data.brv, { staleTime: 3600000, retry: false, refetchOnWindowFocus: false });
  const cases = useQuery('calc-cases', async () => (await clientService.cabinet.getCases({ limit: 100 })).cases, { enabled: role === 'client', refetchOnWindowFocus: false });
  const shared = useQuery('lawyer-deadlines', matterService.deadlines, { enabled: role === 'lawyer', refetchOnWindowFocus: false });
  const matters = shared.data?.matters || [];
  const docs = useQuery('tools-docs', () => clientService.documents.getDocuments({ page: 1, limit: 1 }), { enabled: role === 'client', retry: false, refetchOnWindowFocus: false });
  const limitReady = limit.kind === 'harm' || limit.kind === 'family' || Boolean(limit.from);
  const limits = useQuery(['limitation', limit], async () => (await api.get('/laws/limitation', { params: limit })).data, { enabled: limitReady, retry: false, keepPreviousData: true, refetchOnWindowFocus: false });
  const lim = limitReady && !limits.isError ? limits.data : null;

  const r = ready && !terms.isError ? terms.data : null;
  const left = (step) => (step.daysLeft < 0 ? t('calc.expired', { n: -step.daysLeft }) : step.daysLeft === 0 ? t('calc.lastDay') : t('calc.daysLeft', { n: step.daysLeft }));
  const termText = (term) => (term.days ? t('calc.termDays', { n: term.days }) : t('calc.termMonths', { n: term.months }));
  const tone = (step) => (step.daysLeft < 0 ? 'var(--error)' : step.daysLeft <= 5 ? 'var(--warning)' : 'var(--text2)'); // цвет только у срочного и пропущенного

  const save = async (kind) => {
    const dueAt = `${r[kind].date}T18:00:00+05:00`;
    try {
      if (role === 'lawyer') await matterService.addDeadline(matterId, { title: t(`calc.${kind}Deadline`), dueAt });
      else await clientService.cabinet.createDeadline(caseId, {
        title: t(`calc.${kind}Deadline`), source: 'manual', dueAt, timezone: 'Asia/Tashkent',
        reminders: [{ intervalMinutes: 4320, channel: 'in_app' }, { intervalMinutes: 1440, channel: 'in_app' }],
      });
      setSaved((s) => [...s, kind]);
      toast.success(t(role === 'lawyer' ? 'calc.savedLawyer' : 'calc.saved'));
    } catch (e) { toast.error(e.response?.data?.error || t('common.error')); }
  };

  const point = (kind, title) => {
    const step = r[kind];
    return (
      <li className={step.daysLeft < 0 ? 'chain-missing' : 'chain-document'} style={{ '--proof': tone(step) }}>
        <div style={{ ...text2, fontSize: 13 }}>{title} · {termText(step.term)}</div>
        <p style={big}>{t('calc.until', { date: f.fullDay(step.date) })}</p>
        <p style={{ ...text2, marginTop: 2, fontWeight: 600, color: tone(step) }}>{left(step)}</p>
        {step.movedFrom && <p style={{ ...text2, fontSize: 13 }}>{t('calc.moved', { date: f.fullDay(step.movedFrom) })}</p>}
        {(role === 'lawyer' ? matterId : role === 'client' && caseId) && step.daysLeft > 0 && (saved.includes(kind)
          ? <p style={{ ...text2, fontSize: 13, color: 'var(--success)' }}>{t(role === 'lawyer' ? 'calc.inShared' : 'calc.inDeadlines')} <Link to={role === 'lawyer' ? '/lawyer/deadlines' : '/deadlines'} style={{ color: 'var(--accent-dark)' }}>{t('calc.openDeadlines')}</Link></p>
          : <button type="button" className="chain-link" onClick={() => save(kind)}>{t(role === 'lawyer' ? 'calc.toMatter' : 'calc.remind')}</button>)}
      </li>
    );
  };

  const Frame = role === 'guest' ? GuestFrame : GlassShell;
  const feeSum = courtFee({ court: form.court, price: fee.price, brv: brv.data, appeal: fee.appeal });
  const feeRaw = Math.round((Number(fee.price) * FEE_PERCENT[form.court]) / 100);
  const feeHow = feeSum ? [
    t('tools.feeHow', { p: FEE_PERCENT[form.court], price: f.number(fee.price), raw: f.money(feeRaw) }),
    feeRaw < brv.data && t('tools.feeMin', { brv: f.money(brv.data) }),
    fee.appeal && t('tools.feeHalf', { sum: f.money(feeSum) }),
  ].filter(Boolean).join('; ') : '';
  const brvTotal = brv.data ? brvSum(count, brv.data) : 0;
  const copy = (text) => navigator.clipboard?.writeText(text).then(() => toast.success(t('tools.copied')), () => toast.error(t('common.error')));
  const courtPicker = (
    <div role="radiogroup" aria-labelledby="tools-court-l" className="tools-courts" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 16 }}>
      <span id="tools-court-l" style={{ ...label, margin: '0 4px 0 0' }}>{t('calc.court')}</span>
      {COURTS.map((c) => (
        <button key={c} type="button" role="radio" aria-checked={form.court === c} onClick={() => set({ court: c })} className="tools-chip">
          {t(`calc.court_${c}`)}
        </button>
      ))}
    </div>
  );

  const appealBlock = () => (
    <>
      {role === 'guest' ? (
        <nav aria-label={t('calc.court')} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
          {COURTS.map((c) => (
            <Link key={c} to={`/calculator/${c}`} replace aria-current={form.court === c ? 'page' : undefined} onClick={() => set({ court: c })} className="tools-chip">
              {t(`calc.court_${c}`)}
            </Link>
          ))}
        </nav>
      ) : courtPicker}
      <label style={label} htmlFor="calc-decision">{t('calc.decision')}</label>
      <input id="calc-decision" type="date" value={form.decision} onChange={(e) => set({ decision: e.target.value })} style={{ ...field, maxWidth: 240 }} />
      <label style={{ ...check, marginTop: 8 }}>
        <input type="checkbox" checked={form.appealed} onChange={(e) => set({ appealed: e.target.checked })} style={{ flexShrink: 0, width: 18, height: 18, accentColor: 'var(--accent)' }} />
        {t('calc.appealed')}
      </label>
      {form.appealed && (
        <>
          <label style={label} htmlFor="calc-ruling">{t('calc.ruling')}</label>
          <input id="calc-ruling" type="date" min={form.decision} value={form.ruling} onChange={(e) => set({ ruling: e.target.value })} style={{ ...field, maxWidth: 240 }} />
        </>
      )}
      {form.court === 'economic' && (
        <label style={check}>
          <input type="checkbox" checked={form.special} onChange={(e) => set({ special: e.target.checked })} style={{ flexShrink: 0, width: 18, height: 18, accentColor: 'var(--accent)' }} />
          {t('calc.special')}
        </label>
      )}

      <div aria-live="polite" style={{ marginTop: 24, paddingTop: 24, borderTop: '1px solid var(--border)' }}>
        {terms.isError && <p style={{ ...text2, color: 'var(--error)' }}>{terms.error.response?.data?.error || t('common.error')}</p>}
        {!ready && <p style={text2}>{t('calc.needDate')}</p>}
        {r && (
          <>
            <ol className="case-chain">
              <li className="chain-document" style={{ '--proof': 'var(--text3)' }}>
                <div style={{ ...text2, fontSize: 13 }}>{t('calc.decided')}</div>
                <p style={{ ...big, fontSize: 16, fontWeight: 500 }}>{f.fullDay(r.decision)}</p>
              </li>
              {!r.legalForce.byRuling && point('appeal', t('calc.appeal'))}
              <li className="chain-document" style={{ '--proof': 'var(--text3)' }}>
                <div style={{ ...text2, fontSize: 13 }}>{t(r.legalForce.byRuling ? 'calc.forceByRuling' : 'calc.forceNoAppeal')}</div>
                <p style={{ ...big, fontSize: 16, fontWeight: 500 }}>{f.fullDay(r.legalForce.date)}</p>
              </li>
              {point('cassation', t('calc.cassation'))}
            </ol>
            {role === 'client' && (cases.data?.length > 0 ? (
              <div style={{ marginTop: 20 }}>
                <label style={label} htmlFor="calc-case">{t('calc.caseLabel')}</label>
                <select id="calc-case" value={caseId} onChange={(e) => { setCaseId(e.target.value); setSaved([]); }} style={{ ...field, maxWidth: 420 }}>
                  <option value="">{t('calc.noCase')}</option>
                  {cases.data.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
                </select>
              </div>
            ) : cases.data && <p style={{ ...text2, marginTop: 20, fontSize: 13 }}>{t('calc.noCases')} <Link to="/cases" style={{ color: 'var(--accent-dark)' }}>{t('calc.newCase')}</Link></p>)}
            {role === 'lawyer' && (matters.length > 0 ? (
              <div style={{ marginTop: 20 }}>
                <label style={label} htmlFor="calc-matter">{t('calc.matterLabel')}</label>
                <select id="calc-matter" value={matterId} onChange={(e) => { setMatterId(e.target.value); setSaved([]); }} style={{ ...field, maxWidth: 420 }}>
                  <option value="">{t('calc.noMatter')}</option>
                  {matters.map((m) => <option key={m.id} value={m.id}>{m.client}: {m.title}</option>)}
                </select>
              </div>
            ) : shared.data && <p style={{ ...text2, marginTop: 20, fontSize: 13 }}>{t('calc.noMatters')}</p>)}
            {role === 'guest' && (
              <p style={{ ...text2, marginTop: 20, color: 'var(--text)' }}>
                {t('calc.guestCta')} <Link to="/register" style={{ color: 'var(--accent-dark)', textUnderlineOffset: 3 }}>{t('calc.guestRegister')}</Link>
              </p>
            )}
            <p style={{ ...text2, marginTop: 20, fontSize: 13 }}>{t('calc.caution', { date: f.fullDay(r.verifiedOn) })}</p>
          </>
        )}
      </div>
    </>
  );

  const limBlock = () => (
    <>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 16 }}>
        <div style={{ flex: '1 1 280px', minWidth: 0 }}>
          <label style={label} htmlFor="calc-lim-kind">{t('calc.limKind')}</label>
          <select id="calc-lim-kind" value={limit.kind} onChange={(e) => setLimit({ ...limit, kind: e.target.value })} style={field}>
            {LIMIT_KINDS.map((k) => <option key={k} value={k}>{t(`calc.lim_${k}`)}</option>)}
          </select>
        </div>
        {!['harm', 'family'].includes(limit.kind) && (
          <div style={{ flex: '0 1 240px' }}>
            <label style={label} htmlFor="calc-lim-from">{t(limit.kind === 'laborReinstate' ? 'calc.limFromOrder' : limit.kind === 'laborDamage' ? 'calc.limFromFound' : 'calc.limFrom')}</label>
            <input id="calc-lim-from" type="date" max={todayIso()} value={limit.from} onChange={(e) => setLimit({ ...limit, from: e.target.value })} style={field} />
          </div>
        )}
      </div>
      <div aria-live="polite" style={{ marginTop: 20 }}>
        {limits.isError && <p style={{ ...text2, color: 'var(--error)' }}>{limits.error.response?.data?.error || t('common.error')}</p>}
        {lim && !lim.term && <p style={big}>{t('calc.limNone')}</p>}
        {lim?.date && (
          <>
            <p style={{ ...big, ...huge }} className="tools-result" key={lim.date}>{t('calc.until', { date: f.fullDay(lim.date) })}</p>
            <p style={{ ...text2, marginTop: 2, fontWeight: 600, color: tone(lim) }}>{left(lim)}</p>
          </>
        )}
        {lim && (
          <p style={{ ...text2, marginTop: 10, fontSize: 13 }}>
            <a href={lim.url} target="_blank" rel="noreferrer" style={{ color: 'var(--accent-dark)' }}>{lim.ref}</a>. {t(`calc.limNote_${lim.term ? (lim.kind.startsWith('labor') ? 'labor' : 'civil') : lim.kind}`)}
          </p>
        )}
      </div>
    </>
  );

  // Сумма слева, результат справа крупно; на узком экране результат уходит под поле
  const moneyRow = (input, result, how, copyText) => (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: '12px 24px' }}>
      <div style={{ flex: '1 1 240px', minWidth: 0 }}>{input}</div>
      <div aria-live="polite" style={{ flex: '0 1 auto', minWidth: 0, textAlign: 'right' }} className="tools-out">
        {result ? (
          <>
            <p style={{ ...big, ...huge }} className="tools-result" key={result}>{result}</p>
            <button type="button" className="chain-link" onClick={() => copy(copyText)}>{t('tools.copy')}</button>
          </>
        ) : <p style={{ ...text2, margin: 0 }}>{t('tools.enterSum')}</p>}
      </div>
      {how && <p style={{ ...text2, flexBasis: '100%', margin: 0, fontSize: 14 }}>{how}</p>}
    </div>
  );

  const feeBlock = () => (
    <>
      {courtPicker}
      {!brv.isLoading && !brv.data && <p style={text2}>{t('calc.brvOff')}</p>}
      {brv.data && (
        <>
          {moneyRow(
            <>
              <label style={label} htmlFor="calc-price">{t('calc.feePrice')}</label>
              <input id="calc-price" inputMode="numeric" autoComplete="off" placeholder="40 000 000" value={fee.price && f.number(fee.price)} onChange={(e) => setFee({ ...fee, price: e.target.value.replace(/\D/g, '').slice(0, 14) })} style={{ ...field, fontVariantNumeric: 'tabular-nums' }} />
            </>,
            feeSum ? f.money(feeSum) : '',
            feeHow,
            `${t('calc.feeTitle')} (${t(`calc.court_${form.court}`)}): ${f.money(feeSum)}. ${feeHow}`,
          )}
          <label style={{ ...check, marginTop: 8 }}>
            <input type="checkbox" checked={fee.appeal} onChange={(e) => setFee({ ...fee, appeal: e.target.checked })} style={{ flexShrink: 0, width: 18, height: 18, accentColor: 'var(--accent)' }} />
            {t('calc.feeAppeal')}
          </label>
          {form.court === 'admin' && <p style={{ ...text2, marginTop: 10 }}>{t('calc.feeAdmin')}</p>}
          <p style={{ ...text2, marginTop: 10, fontSize: 13 }}>{t('calc.feeNote', { date: f.fullDay(FEE_EDITION) })} <a href={FEE_LAW_URL} target="_blank" rel="noreferrer" style={{ color: 'var(--accent-dark)' }}>{t('calc.feeLaw')}</a></p>
        </>
      )}
    </>
  );

  const brvBlock = () => (
    <>
      {brv.isLoading && <p style={text2}>{t('common.loading')}</p>}
      {!brv.isLoading && !brv.data && <p style={text2}>{t('calc.brvOff')}</p>}
      {brv.data && moneyRow(
        <>
          <label style={label} htmlFor="calc-brv">{t('calc.brvCount')}</label>
          <input id="calc-brv" inputMode="decimal" autoComplete="off" value={count} onChange={(e) => setCount(e.target.value.replace(/[^\d.,]/g, '').slice(0, 8))} style={{ ...field, maxWidth: 160 }} />
        </>,
        brvTotal ? f.money(brvTotal) : '',
        brvTotal ? t('tools.brvHow', { n: count, brv: f.money(brv.data) }) : '',
        `${count} ${t('calc.brvTitle')}: ${f.money(brvTotal)}. ${t('calc.brvNow', { sum: f.money(brv.data) })}`,
      )}
      {brv.data && <p style={{ ...text2, marginTop: 14, fontSize: 13 }}>{t('calc.brvNote')}</p>}
    </>
  );

  const blocks = { appeal: appealBlock, lim: limBlock, fee: feeBlock, brv: brvBlock };
  const hub = role === 'client';
  const lastDoc = docs.data?.documents?.[0];
  const tools = [
    { to: '/draft', title: t('tools.draftTitle'), text: t('tools.draftText') },
    { to: '/compare', title: t('tools.compareTitle'), text: t('tools.compareText') },
    { to: '/documents', title: t('tools.docsTitle'), text: docs.data?.total ? t('tools.docsLine', { n: docs.data.total, name: lastDoc?.name || '' }) : t('tools.docsEmpty') },
  ];

  return (
    <Frame active={role === 'lawyer' ? '/lawyer/calc' : '/calc'} title={hub ? t('tools.title') : pageTitle} subtitle={role === 'guest' ? t(fixedCourt ? `calc.seoText_${fixedCourt}` : 'calc.seoText') : hub ? undefined : t('calc.subtitle')} role={role}>
      <style>{TOOLS_CSS}</style>
      <div className={`tools-desk${hub ? ' hub' : ''}`}>
        {hub && <p className="tools-lead" style={{ ...text2, margin: '0 0 16px' }}>{t('tools.subtitle')}</p>}
        <section className="tools-glass" aria-labelledby="tools-calc-h">
          <div>{/* обёртка: телефонный каркас сплющивает section > h2 в плоский список */}
            <h2 id="tools-calc-h" style={serifH}>{t('tools.calcTitle')}</h2>
            <p style={{ ...text2, margin: '4px 0 16px', fontSize: 14 }}>{t('tools.calcNote')}</p>
          </div>
          <div role="group" aria-label={t('tools.kinds')} className="tools-kinds">
            {KINDS.map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{t(`tools.kind_${k}`)}</button>
            ))}
          </div>
          <div key={kind} className="tools-pane" style={{ paddingTop: 20 }}>{blocks[kind]()}</div>
        </section>

        {hub && (
          <nav aria-label={t('tools.more')} className="tools-glass tools-rows">
            {tools.map((x) => (
              <Link key={x.to} to={x.to} className="tools-row">
                <span style={{ minWidth: 0 }}>
                  <b style={{ ...serifH, display: 'block', fontSize: 18 }}>{x.title}</b>
                  <small style={{ ...text2, display: 'block', marginTop: 4, fontSize: 14, overflowWrap: 'anywhere' }}>{x.text}</small>
                </span>
                <span aria-hidden="true" className="tools-go">→</span>
              </Link>
            ))}
          </nav>
        )}
      </div>
    </Frame>
  );
};

export default CalcPage;
