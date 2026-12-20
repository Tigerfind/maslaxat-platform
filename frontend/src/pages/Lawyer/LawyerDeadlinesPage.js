import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import { EventNoteOutlined } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import EmptyState from '../../components/UI/EmptyState';
import MonthGrid from '../../components/UI/MonthGrid';
import { SkeletonLine } from '../../components/UI/Skeleton';
import { Section } from '../../components/Client/CaseAnalysis';
import { card, ghostBtn, goldBtn } from '../../components/Client/caseUi';
import { errorText, field, linkBtn, matterFormat, text2 } from '../../components/Matters/matterUi';
import matterService from '../../services/matterService';
import { matchMatter } from '../../components/UI/commandParse';
import { localeForLanguage } from '../../utils/consultationLocale';
import { useTranslation } from '../../i18n';

const label = { display: 'block', marginBottom: 6, fontSize: 14, color: 'var(--text2)' };
const tashkentDay = (value) => new Date(new Date(value).getTime() + 5 * 3600000).toISOString().slice(0, 10);
export const daysLeft = (dueAt, now = Date.now()) => Math.round((Date.parse(tashkentDay(dueAt)) - Date.parse(tashkentDay(now))) / 86400000);

/** Общие сроки: всё, что стоит в делах, которые клиенты открыли юристу. Тот же список клиент видит у себя. */
const LawyerDeadlinesPage = () => {
  const { t, language } = useTranslation();
  const f = matterFormat(t, language);
  const cache = useQueryClient();
  const [form, setForm] = useState(null);
  const [day, setDay] = useState(''); // день, выбранный в сетке месяца
  const { data, isError, refetch } = useQuery('lawyer-deadlines', matterService.deadlines, { staleTime: 0 });
  const done = () => { setForm(null); cache.invalidateQueries('lawyer-deadlines'); };
  const add = useMutation(() => matterService.addDeadline(form.matterId, { title: form.title, dueAt: `${form.day}T18:00:00+05:00` }), {
    onSuccess: () => { toast.success(t('ldl.added')); done(); }, onError: (err) => toast.error(errorText(err, t)),
  });
  const remove = useMutation((d) => matterService.removeDeadline(d.matterId, d.id), { onSuccess: done, onError: (err) => toast.error(errorText(err, t)) });

  const matters = data?.matters || [];
  const month = (value) => new Intl.DateTimeFormat(localeForLanguage(language), { month: 'long', year: 'numeric', timeZone: 'Asia/Tashkent' }).format(new Date(value));
  const tone = (n) => (n < 0 ? 'var(--error)' : n <= 5 ? 'var(--warning)' : 'var(--text2)'); // цвет только у срочного и пропущенного
  // Сроки и консультации одним списком по времени
  const events = [
    ...(data?.deadlines || []).map((d) => ({ ...d, at: d.dueAt })),
    ...(data?.consultations || []).map((c) => ({ ...c, at: c.startAt, meet: true })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));
  const marks = events.reduce((acc, e) => { (acc[tashkentDay(e.at)] ||= []).push(e.meet ? { meet: true } : { color: tone(daysLeft(e.at)) }); return acc; }, {});
  const dayLabel = (d, list) => t('ldl.dayLabel', { date: f.fullDay(d), d: list.filter((m) => !m.meet).length, c: list.filter((m) => m.meet).length });
  const time = (value) => new Intl.DateTimeFormat(localeForLanguage(language), { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Tashkent' }).format(new Date(value));
  const groups = events.filter((e) => !day || tashkentDay(e.at) === day).reduce((acc, d) => { (acc[month(d.at)] ||= []).push(d); return acc; }, {});
  const left = (n) => (n < 0 ? t('ldl.overdue', { n: -n }) : n === 0 ? t('ldl.today') : t('ldl.daysLeft', { n }));
  const open = () => setForm({ matterId: matters[0]?.id || '', title: '', day: '' });
  // Пришли из командной строки («срок Каримовой на 9 января»): форма открыта и заполнена, человеку остаётся проверить и сохранить
  const prefill = useLocation().state?.prefill;
  const navigate = useNavigate();
  useEffect(() => {
    if (!prefill || !data) return;
    const list = data.matters || [];
    if (list.length) setForm({ matterId: (matchMatter(prefill.title, list) || list[0]).id, title: prefill.title, day: prefill.day });
    navigate('.', { replace: true, state: null });
  }, [prefill, data, navigate]);

  return (
    <GlassShell active="/lawyer/deadlines" title={t('ldl.title')} subtitle={t('ldl.subtitle')} role="lawyer">
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        {!data && !isError && <section style={{ ...card, padding: 26 }}><SkeletonLine width="50%" height={18} /><SkeletonLine style={{ marginTop: 16 }} /></section>}
        {isError && <section role="alert" style={{ ...card, padding: 26 }}><p style={{ ...text2, marginBottom: 14 }}>{t('matters.error')}</p><button type="button" onClick={() => refetch()} style={ghostBtn}>{t('cases.retry')}</button></section>}

        {data && matters.length > 0 && (form ? (
          <form onSubmit={(e) => { e.preventDefault(); add.mutate(); }} style={{ ...card, padding: 'clamp(18px, 3vw, 26px)', marginBottom: 16, display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 16 }}>
            <div style={{ flex: '1 1 100%' }}>
              <label style={label} htmlFor="ldl-matter">{t('ldl.matter')}</label>
              <select id="ldl-matter" style={field} value={form.matterId} onChange={(e) => setForm({ ...form, matterId: e.target.value })} required>
                {matters.map((m) => <option key={m.id} value={m.id}>{m.client}: {m.title}</option>)}
              </select>
            </div>
            <div style={{ flex: '1 1 260px', minWidth: 0 }}>
              <label style={label} htmlFor="ldl-title">{t('ldl.what')}</label>
              <input id="ldl-title" style={field} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} maxLength={200} placeholder={t('ldl.whatHint')} required autoFocus />
            </div>
            <div style={{ flex: '0 0 180px' }}>
              <label style={label} htmlFor="ldl-day">{t('ldl.when')}</label>
              <input id="ldl-day" type="date" style={field} min={tashkentDay(Date.now())} value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} required />
            </div>
            <p style={{ ...text2, flex: '1 1 100%', fontSize: 13 }}>{t('ldl.shared')}</p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, flex: '1 1 100%' }}>
              <button type="submit" disabled={add.isLoading} style={goldBtn}>{t('ldl.save')}</button>
              <button type="button" onClick={() => setForm(null)} style={ghostBtn}>{t('common.cancel')}</button>
            </div>
          </form>
        ) : <button type="button" onClick={open} style={{ ...goldBtn, marginBottom: 16 }}>{t('ldl.add')}</button>)}

        {data && events.length > 0 && (
          <section style={{ ...card, padding: 'clamp(14px, 3vw, 22px)', marginBottom: 16 }}>
            <MonthGrid marks={marks} today={tashkentDay(Date.now())} picked={day} onPick={setDay} labelOf={dayLabel} />
            <p style={{ ...text2, marginTop: 10, fontSize: 13 }}>
              {day
                ? <>{t('ldl.pickedDay', { date: f.fullDay(day) })} <button type="button" onClick={() => setDay('')} style={{ ...linkBtn, minHeight: 0, fontSize: 13 }}>{t('ldl.dayAll')}</button></>
                : <><span className="month-grid" style={{ display: 'inline' }}><i style={{ position: 'static', display: 'inline-flex', verticalAlign: 'middle' }}><b style={{ '--dot': 'var(--success)' }} /></i></span> {t('ldl.legendDeadline')} · <span className="month-grid" style={{ display: 'inline' }}><i style={{ position: 'static', display: 'inline-flex', verticalAlign: 'middle' }}><b className="meet" /></i></span> {t('ldl.legendMeet')}</>}
            </p>
          </section>
        )}

        {data && !events.length && !form && (
          <section style={card}>
            <EmptyState icon={<EventNoteOutlined />} title={t('ldl.emptyTitle')} subtitle={t(matters.length ? 'ldl.emptyHint' : 'ldl.noShared')} />
          </section>
        )}

        {Object.entries(groups).map(([name, items]) => (
          <Section key={name} title={name}>
            <ol className="case-chain">
              {items.map((d) => {
                const n = daysLeft(d.at);
                if (d.meet) return (
                  <li key={`c${d.id}`} className="chain-words" style={{ '--proof': 'var(--text)' }}>
                    <div style={{ ...text2, fontSize: 13 }}>{f.fullDay(d.at)}, {time(d.at)}</div>
                    <p style={{ margin: '2px 0', fontSize: 16, fontWeight: 500, color: 'var(--text)' }}>{t('ldl.meeting')}: {d.client}</p>
                    <Link to="/lawyer/consultations" style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, fontSize: 13, color: 'var(--accent-dark)', textUnderlineOffset: 3 }}>{t('ldl.openSchedule')}</Link>
                  </li>
                );
                return (
                  <li key={d.id} className={n < 0 ? 'chain-missing' : 'chain-document'} style={{ '--proof': tone(n) }}>
                    <div style={{ ...text2, fontSize: 13 }}>{f.fullDay(d.dueAt)} · <span style={{ fontWeight: 600, color: tone(n) }}>{left(n)}</span></div>
                    <p style={{ margin: '2px 0', fontSize: 16, fontWeight: 500, color: 'var(--text)', overflowWrap: 'anywhere' }}>{d.title}</p>
                    <p style={{ ...text2, fontSize: 13 }}>
                      {d.client} · <Link to={`/lawyer/matters/${d.matterId}/case`} style={{ color: 'var(--accent-dark)', textUnderlineOffset: 3 }}>{d.matterTitle}</Link> · {t(d.source === 'lawyer' ? 'ldl.byYou' : 'ldl.byClient')}
                    </p>
                    {d.source === 'lawyer' && (
                      <button type="button" disabled={remove.isLoading} onClick={() => window.confirm(t('ldl.removeConfirm')) && remove.mutate(d)} style={{ ...linkBtn, fontSize: 13, color: 'var(--text2)' }}>{t('ldl.remove')}</button>
                    )}
                  </li>
                );
              })}
            </ol>
          </Section>
        ))}
      </div>
    </GlassShell>
  );
};

export default LawyerDeadlinesPage;
