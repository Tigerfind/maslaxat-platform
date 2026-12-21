import React, { useEffect, useMemo, useState } from 'react';
import { toast } from 'react-toastify';
import { Dialog, CircularProgress, useMediaQuery } from '@mui/material';
import adminService from '../../services/adminService';
import { useTranslation } from '../../i18n';
import GlassShell from '../../components/GlassKit/GlassShell';
import ErrorState from '../../components/UI/ErrorState';
import ConfirmDialog from '../../components/UI/ConfirmDialog';
import '../../components/Admin/promos.css';

// Заготовки в порядке, как их назвал владелец. kind — механизм на сервере, остальное — начальные значения.
export const PRESETS = [
  { key: 'friends', kind: 'plan', start: { plan: 'pro', planDays: '', usageLimit: '10' } },
  { key: 'ai', kind: 'ai', start: { aiCredits: '5', usageLimit: '' } },
  { key: 'days', kind: 'plan', start: { plan: 'pro', planDays: '30', usageLimit: '' } },
  { key: 'discount', kind: 'discount', start: { discountPercent: '10', minAmount: '0', usageLimit: '' } },
  { key: 'gift', kind: 'plan', start: { plan: 'pro', planDays: '30', usageLimit: '1' } },
];
const presetOf = (p) => p.preset || (p.kind === 'ai' ? 'ai' : p.kind === 'plan' ? 'days' : 'discount');
const BLANK = { code: '', plan: 'pro', planDays: '', aiCredits: '5', discountPercent: '10', minAmount: '0', usageLimit: '', expiresAt: '', audience: 'all', onePerUser: true, note: '' };
const dayIso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const plusDays = (n) => dayIso(new Date(Date.now() + n * 86400000));
// Подарок открывается открыткой /gift/КОД (экран сессии дизайна), остальные коды — /promo/КОД
export const linkOf = (code, preset) => `${window.location.origin}/${preset === 'gift' ? 'gift' : 'promo'}/${encodeURIComponent(code)}`;

/** Что даёт код — одной фразой (и в списке, и в форме). */
export const givesText = (t, p) => {
  if (p.kind === 'ai') return t('promoKit.g_ai', { n: p.aiCredits });
  if (p.kind === 'discount') {
    const base = t('promoKit.g_discount', { n: p.discountPercent });
    return Number(p.minAmount) > 0 ? `${base}, ${t('promoKit.g_min', { sum: Number(p.minAmount).toLocaleString('ru-RU') })}` : base;
  }
  const plan = t(`aiLimit.plan_${p.plan}`);
  return p.planDays ? t('promoKit.g_plan', { plan, n: p.planDays }) : t('promoKit.g_planForever', { plan });
};

/** Правила кода целиком: «Человек получит … Код сработает …, по одному разу на человека, только для клиентов, до 31.01.2027». */
export const sentence = (t, p, fmt) => {
  const parts = [
    p.usageLimit ? t('promoKit.s_limit', { n: p.usageLimit }) : t('promoKit.s_noLimit'),
    p.onePerUser ? t('promoKit.s_once') : t('promoKit.s_many'),
    t(`promoKit.s_aud_${p.audience || 'all'}`),
    p.expiresAt ? t('promoKit.s_until', { date: fmt(p.expiresAt) }) : t('promoKit.s_forever'),
  ];
  const tail = parts.join(', ');
  return `${t('promoKit.s_gets', { what: givesText(t, p) })} ${tail}${tail.endsWith('.') ? '' : '.'}`; // «2027 г.» уже с точкой
};

const copy = async (text, ok, t) => {
  try { await navigator.clipboard.writeText(text); toast.success(ok); }
  catch { toast.error(t('promoKit.copyFail')); }
};

const AdminPromosPage = () => {
  const { t, language } = useTranslation();
  const phone = useMediaQuery('(max-width:599px)');
  const locale = language === 'en' ? 'en-US' : language === 'uz' ? 'uz-UZ' : 'ru-RU';
  const fmt = (d) => new Date(d).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
  const fmtTime = (d) => new Date(d).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  const [promos, setPromos] = useState(null);
  const [error, setError] = useState(null);
  const [events, setEvents] = useState(null);
  const [tab, setTab] = useState('active');
  const [editing, setEditing] = useState(null); // { id|null, preset, form, done: promo|null }
  const [saving, setSaving] = useState(false);
  const [who, setWho] = useState(null);
  const [removing, setRemoving] = useState(null);

  const load = async () => {
    try {
      const data = await adminService.promos.getPromos();
      setPromos(Array.isArray(data) ? data : []);
      setError(null);
    } catch (e) { setError(e); setPromos([]); }
  };
  const loadEvents = () => adminService.promos.events().then(setEvents).catch(() => setEvents([]));
  useEffect(() => { load(); loadEvents(); }, []);

  const state = (p) => {
    if (!p.isActive) return 'off';
    if (p.expiresAt && new Date(p.expiresAt) < new Date()) return 'expired';
    if (p.usageLimit && p.usedCount >= p.usageLimit) return 'exhausted';
    return null;
  };
  const live = useMemo(() => (promos || []).filter((p) => !state(p)), [promos]);
  const shown = tab === 'active' ? live : promos || [];

  const newCode = async () => {
    try { return (await adminService.promos.newCode()).code; } catch { return ''; }
  };
  const openCreate = async () => {
    const preset = PRESETS[0];
    setEditing({ id: null, preset: preset.key, form: { ...BLANK, ...preset.start }, done: null });
    const code = await newCode();
    setEditing((e) => (e && !e.id && !e.form.code ? { ...e, form: { ...e.form, code } } : e));
  };
  const openEdit = (p) => setEditing({
    id: p.id, preset: presetOf(p), done: null,
    form: {
      ...BLANK,
      ...Object.fromEntries(Object.keys(BLANK).map((k) => [k, p[k] ?? (k === 'planDays' || k === 'usageLimit' ? '' : BLANK[k])])),
      expiresAt: p.expiresAt ? dayIso(new Date(p.expiresAt)) : '',
    },
  });
  const pick = (key) => setEditing((e) => {
    const preset = PRESETS.find((x) => x.key === key);
    return { ...e, preset: key, form: { ...e.form, ...preset.start, audience: preset.kind === 'discount' ? 'client' : e.form.audience === 'client' ? 'all' : e.form.audience } };
  });
  const set = (k) => (ev) => {
    const v = ev?.target ? (ev.target.type === 'checkbox' ? ev.target.checked : ev.target.value) : ev;
    setEditing((e) => ({ ...e, form: { ...e.form, [k]: k === 'code' ? String(v).toUpperCase().replace(/\s/g, '') : v } }));
  };

  const preset = editing && PRESETS.find((x) => x.key === editing.preset);
  const kind = preset?.kind;
  const draft = editing && { ...editing.form, kind, audience: kind === 'discount' ? 'client' : editing.form.audience, onePerUser: kind === 'discount' ? editing.form.onePerUser : true };

  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    const f = draft;
    const body = {
      usageLimit: f.usageLimit, expiresAt: f.expiresAt || null, note: f.note,
      ...(kind === 'plan' && { planDays: f.planDays }),
      ...(kind === 'ai' && { aiCredits: f.aiCredits }),
      ...(kind === 'discount' && { discountPercent: f.discountPercent, minAmount: f.minAmount, onePerUser: f.onePerUser }),
      ...(kind !== 'discount' && { audience: f.audience }),
    };
    try {
      if (editing.id) {
        await adminService.promos.update(editing.id, body);
        toast.success(t('promoKit.saved'));
        setEditing(null);
      } else {
        const made = await adminService.promos.create({ ...body, code: f.code, kind, preset: editing.preset, ...(kind === 'plan' && { plan: f.plan }) });
        setEditing((x) => ({ ...x, done: made }));
      }
      load(); loadEvents();
    } catch (err) {
      toast.error(err.response?.data?.error || t('common.error'));
    } finally { setSaving(false); }
  };

  const toggle = async (p) => {
    const next = !p.isActive;
    setPromos((list) => list.map((x) => (x.id === p.id ? { ...x, isActive: next } : x)));
    try { await adminService.promos.update(p.id, { isActive: next }); loadEvents(); }
    catch (err) {
      setPromos((list) => list.map((x) => (x.id === p.id ? { ...x, isActive: !next } : x)));
      toast.error(err.response?.data?.error || t('common.error'));
    }
  };
  const remove = async () => {
    setSaving(true);
    try {
      await adminService.promos.remove(removing.id);
      setPromos((list) => list.filter((x) => x.id !== removing.id));
      toast.success(t('promoKit.removed'));
      setRemoving(null); loadEvents();
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); }
    finally { setSaving(false); }
  };
  const openWho = async (p) => {
    setWho({ promo: p, rows: null });
    try { setWho({ promo: p, rows: await adminService.promos.redemptions(p.id) }); }
    catch (err) { setWho(null); toast.error(err.response?.data?.error || t('common.error')); }
  };

  const change = (ev) => Object.entries(ev.meta?.changes || {})
    .map(([k, [a, b]]) => `${t(`promoKit.f_${k}`)}: ${a ?? t('promoKit.none')} → ${b ?? t('promoKit.none')}`).join('; ');

  return (
    <GlassShell active="/admin/promos" title={t('adminPromo.title')} role="admin">
      <div className="promos">
        <div className="promos-head">
          <div className="promos-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'active'} onClick={() => setTab('active')}>{t('promoKit.tabActive')} <small>{live.length}</small></button>
            <button type="button" role="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>{t('promoKit.tabAll')} <small>{promos?.length || 0}</small></button>
          </div>
          <button type="button" className="promos-add" onClick={openCreate}>{t('promoKit.add')}</button>
        </div>

        {promos === null ? <div className="promos-wait"><CircularProgress size={24} sx={{ color: 'var(--accent)' }} /></div>
          : error ? <ErrorState error={error} onRetry={load} />
            : shown.length === 0 ? <p className="promos-empty">{tab === 'active' && promos.length ? t('promoKit.emptyActive') : t('promoKit.empty')}</p>
              : (
                <ul className="promos-list">
                  {shown.map((p) => {
                    const st = state(p);
                    return (
                      <li key={p.id} className={st ? 'is-dim' : undefined}>
                        <div className="promo-main">
                          <p className="promo-code"><b>{p.code}</b><span>{t(`promoKit.p_${presetOf(p)}`)}</span>{st && <em>{t(`promoKit.${st}`)}</em>}</p>
                          <p className="promo-gives">{givesText(t, p)} · {t(`promoKit.s_aud_${p.audience}`)} · {p.expiresAt ? t('promoKit.s_until', { date: fmt(p.expiresAt) }) : t('promoKit.s_forever')}</p>
                          {p.note && <p className="promo-note">{p.note}</p>}
                        </div>
                        <button type="button" className="promo-used" onClick={() => openWho(p)} disabled={!p.usedCount} aria-label={`${t('promoKit.whoTitle', { code: p.code })}`}>
                          <b>{p.usageLimit ? t('promoKit.usedOf', { n: p.usedCount || 0, limit: p.usageLimit }) : t('promoKit.used', { n: p.usedCount || 0 })}</b>
                          {p.newPeople > 0 && <span>{t('promoKit.fresh', { n: p.newPeople })}</span>}
                        </button>
                        <div className="promo-acts">
                          <button type="button" onClick={() => copy(p.code, t('promoKit.copiedCode'), t)}>{t('promoKit.copyCode')}</button>
                          <button type="button" onClick={() => copy(linkOf(p.code, p.preset), t('promoKit.copiedLink'), t)}>{t('promoKit.copyLink')}</button>
                          <button type="button" onClick={() => toggle(p)}>{p.isActive ? t('promoKit.turnOff') : t('promoKit.turnOn')}</button>
                          <button type="button" onClick={() => openEdit(p)}>{t('promoKit.edit')}</button>
                          {!p.usedCount && <button type="button" className="danger" onClick={() => setRemoving(p)}>{t('promoKit.remove')}</button>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

        <details className="promos-log" onToggle={(e) => e.currentTarget.open && loadEvents()}>
          <summary>{t('promoKit.log')}</summary>
          {events === null ? <p className="promos-empty">…</p> : events.length === 0 ? <p className="promos-empty">{t('promoKit.logEmpty')}</p> : (
            <ol>
              {events.map((ev) => (
                <li key={ev.id}>
                  <time dateTime={ev.at}>{fmtTime(ev.at)}</time>
                  <span><b>{ev.admin?.name || ev.admin?.email || '—'}</b> {t(`promoKit.a_${ev.action.split('.')[1]}`)} <code>{ev.meta?.code}</code>{change(ev) && <small> · {change(ev)}</small>}</span>
                </li>
              ))}
            </ol>
          )}
        </details>
      </div>

      <Dialog open={Boolean(editing)} onClose={() => !saving && setEditing(null)} fullWidth maxWidth="sm" fullScreen={phone} PaperProps={{ className: 'promo-sheet' }}>
        {editing?.done ? (
          <div className="promo-done">
            <h2>{t('promoKit.done')}</h2>
            <p className="promo-done-code">{editing.done.code}</p>
            <p className="promo-sentence">{sentence(t, editing.done, fmt)}</p>
            <p className="promo-hint">{t('promoKit.doneHint')}</p>
            <div className="promo-done-acts">
              <button type="button" className="promos-add" onClick={() => copy(editing.done.code, t('promoKit.copiedCode'), t)}>{t('promoKit.copyCode')}</button>
              <button type="button" className="promo-ghost" onClick={() => copy(linkOf(editing.done.code, editing.done.preset), t('promoKit.copiedLink'), t)}>{t('promoKit.copyLink')}</button>
              <button type="button" className="promo-ghost" onClick={() => setEditing(null)}>{t('common.close')}</button>
            </div>
          </div>
        ) : editing && (
          <form onSubmit={save} noValidate>
            <h2>{editing.id ? t('promoKit.edit') : t('promoKit.add')}</h2>
            <fieldset className="promo-kinds" disabled={Boolean(editing.id)}>
              <legend>{t('promoKit.whatGives')}</legend>
              {PRESETS.map((x) => (
                <label key={x.key} className={editing.preset === x.key ? 'is-on' : undefined}>
                  <input type="radio" name="preset" checked={editing.preset === x.key} onChange={() => pick(x.key)} />
                  <b>{t(`promoKit.p_${x.key}`)}</b><span>{t(`promoKit.p_${x.key}Hint`)}</span>
                </label>
              ))}
            </fieldset>

            <div className="promo-grid">
              <label className="promo-field wide"><span>{t('promoKit.code')}</span>
                <span className="promo-code-row">
                  <input value={editing.form.code} onChange={set('code')} disabled={Boolean(editing.id)} maxLength={32} spellCheck={false} autoCapitalize="characters" aria-describedby="promo-code-hint" />
                  {!editing.id && <button type="button" className="promo-ghost" onClick={async () => set('code')(await newCode())}>{t('promoKit.regen')}</button>}
                </span>
                <small id="promo-code-hint" className={!editing.id && editing.form.code.length > 0 && editing.form.code.replace(/-/g, '').length < 8 ? 'warn' : undefined}>
                  {!editing.id && editing.form.code.length > 0 && editing.form.code.replace(/-/g, '').length < 8 ? t('promoKit.codeShort') : t('promoKit.codeRule')}
                </small>
              </label>

              {kind === 'plan' && (<>
                <label className="promo-field"><span>{t('promoKit.plan')}</span>
                  <select value={editing.form.plan} onChange={set('plan')} disabled={Boolean(editing.id)}>
                    <option value="basic">{t('aiLimit.plan_basic')}</option><option value="pro">{t('aiLimit.plan_pro')}</option>
                  </select></label>
                <label className="promo-field"><span>{t('promoKit.days')}</span>
                  <input type="number" min={1} max={3650} inputMode="numeric" value={editing.form.planDays} onChange={set('planDays')} placeholder={t('promoKit.forever')} />
                  <span className="promo-quick">{[[7, 'week'], [30, 'month'], ['', 'forever']].map(([v, k]) => (
                    <button type="button" key={k} aria-pressed={String(editing.form.planDays) === String(v)} onClick={() => set('planDays')(String(v))}>{t(`promoKit.${k}`)}</button>))}</span>
                </label>
              </>)}
              {kind === 'ai' && (
                <label className="promo-field"><span>{t('promoKit.aiCredits')}</span>
                  <input type="number" min={1} max={1000} inputMode="numeric" value={editing.form.aiCredits} onChange={set('aiCredits')} /></label>
              )}
              {kind === 'discount' && (<>
                <label className="promo-field"><span>{t('promoKit.pct')}</span>
                  <input type="number" min={1} max={100} inputMode="numeric" value={editing.form.discountPercent} onChange={set('discountPercent')} /></label>
                <label className="promo-field"><span>{t('promoKit.minAmount')}</span>
                  <input type="number" min={0} step={1000} inputMode="numeric" value={editing.form.minAmount} onChange={set('minAmount')} /></label>
              </>)}

              <label className="promo-field"><span>{t('promoKit.limit')}</span>
                <input type="number" min={1} inputMode="numeric" value={editing.form.usageLimit} onChange={set('usageLimit')} placeholder="∞" disabled={editing.preset === 'gift'} />
                <small>{editing.preset === 'gift' ? t('promoKit.p_giftHint') : t('promoKit.limitEmpty')}</small></label>
              <label className="promo-field"><span>{t('promoKit.until')}</span>
                <input type="date" min={dayIso(new Date())} value={editing.form.expiresAt} onChange={set('expiresAt')} />
                <span className="promo-quick">{[[7, 'week'], [30, 'month'], [0, 'forever']].map(([n, k]) => {
                  const v = n ? plusDays(n) : '';
                  return <button type="button" key={k} aria-pressed={editing.form.expiresAt === v} onClick={() => set('expiresAt')(v)}>{t(`promoKit.${k}`)}</button>;
                })}</span></label>

              <div className="promo-field wide" role="group" aria-labelledby="promo-who"><span id="promo-who">{t('promoKit.who')}</span>
                {kind === 'discount' ? <small>{t('promoKit.whoDiscount')}</small> : (
                  <span className="promo-seg">{['all', 'client', 'lawyer'].map((a) => (
                    <button type="button" key={a} aria-pressed={editing.form.audience === a} onClick={() => set('audience')(a)}>{t(`promoKit.who_${a}`)}</button>))}</span>
                )}
              </div>
              <label className="promo-check wide">
                <input type="checkbox" checked={draft.onePerUser} onChange={set('onePerUser')} disabled={kind !== 'discount'} />
                <span>{t('promoKit.once')}{kind !== 'discount' && <small>{t('promoKit.onceFixed')}</small>}</span>
              </label>
              <label className="promo-field wide"><span>{t('promoKit.note')}</span>
                <input value={editing.form.note} onChange={set('note')} maxLength={200} placeholder={t('promoKit.notePh')} /></label>
            </div>

            <p className="promo-sentence" aria-live="polite">{sentence(t, draft, fmt)}</p>
            <div className="promo-done-acts">
              <button type="submit" className="promos-add" disabled={saving}>{saving ? t('promoKit.creating') : editing.id ? t('promoKit.save') : t('promoKit.create')}</button>
              <button type="button" className="promo-ghost" onClick={() => setEditing(null)} disabled={saving}>{t('common.cancel')}</button>
            </div>
          </form>
        )}
      </Dialog>

      <Dialog open={Boolean(who)} onClose={() => setWho(null)} fullWidth maxWidth="sm" fullScreen={phone} PaperProps={{ className: 'promo-sheet' }}>
        {who && (
          <div>
            <h2>{t('promoKit.whoTitle', { code: who.promo.code })}</h2>
            {!who.rows ? <div className="promos-wait"><CircularProgress size={24} sx={{ color: 'var(--accent)' }} /></div>
              : who.rows.length === 0 ? <p className="promos-empty">{t('promoKit.nobody')}</p> : (<>
                <p className="promo-hint">{t('promoKit.whoSum', { n: who.rows.length, fresh: who.rows.filter((r) => r.new).length })}. {t('promoKit.whoNewHint')}</p>
                <ol className="promo-who">
                  {who.rows.map((r) => (
                    <li key={r.id}>
                      <span><b>{r.user?.name || '—'}</b>{r.user?.role === 'lawyer' && <em>{t('promoKit.lawyerTag')}</em>}{r.new && <em className="new">{t('promoKit.whoNew')}</em>}
                        <small>{[r.user?.email, r.user?.phone].filter(Boolean).join(' · ')}</small></span>
                      <time dateTime={r.at}>{fmtTime(r.at)}</time>
                    </li>
                  ))}
                </ol>
              </>)}
            <div className="promo-done-acts"><button type="button" className="promo-ghost" onClick={() => setWho(null)}>{t('common.close')}</button></div>
          </div>
        )}
      </Dialog>

      <ConfirmDialog
        open={Boolean(removing)}
        title={t('promoKit.removeAsk', { code: removing?.code || '' })}
        message={removing ? givesText(t, removing) : ''}
        confirmLabel={t('promoKit.remove')}
        danger
        busy={saving}
        onConfirm={remove}
        onClose={() => setRemoving(null)}
      />
    </GlassShell>
  );
};

export default AdminPromosPage;
