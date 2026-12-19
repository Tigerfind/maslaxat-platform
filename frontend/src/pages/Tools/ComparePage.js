import React, { useState } from 'react';
import { useMutation } from 'react-query';
import GlassShell from '../../components/GlassKit/GlassShell';
import { Section } from '../../components/Client/CaseAnalysis';
import { card, ghostBtn, goldBtn } from '../../components/Client/caseUi';
import { text2 } from '../../components/Matters/matterUi';
import api from '../../services/api';
import { useTranslation } from '../../i18n';

const ACCEPT = '.docx,.pdf,.txt';
const TAGS = ['money', 'term', 'liability'];
const chip = (on) => ({ ...ghostBtn, minHeight: 36, padding: '6px 14px', fontSize: 14, ...(on ? { background: 'var(--text)', color: 'var(--surface)', border: '1px solid var(--text)' } : null) });

const FilePick = ({ id, label, file, onPick }) => {
  const { t } = useTranslation();
  return (
    <label htmlFor={id} className="compare-pick" style={{ flex: '1 1 260px', minWidth: 0 }}>
      <span style={{ display: 'block', fontSize: 13, color: 'var(--text2)' }}>{label}</span>
      <span style={{ display: 'block', marginTop: 4, fontSize: 16, fontWeight: file ? 600 : 400, color: file ? 'var(--text)' : 'var(--accent-dark)', overflowWrap: 'anywhere' }}>{file ? file.name : t('cmp.pick')}</span>
      <input id={id} type="file" accept={ACCEPT} onChange={(e) => onPick(e.target.files[0] || null)} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
    </label>
  );
};

/** Что изменили в договоре: две версии, разница по пунктам. Сравнивает программа, не ИИ. */
const ComparePage = ({ role = 'client' }) => {
  const { t } = useTranslation();
  const [files, setFiles] = useState({ before: null, after: null });
  const [tag, setTag] = useState('');
  const [all, setAll] = useState(false);
  const run = useMutation(async () => {
    const body = new FormData();
    body.append('before', files.before);
    body.append('after', files.after);
    return (await api.post('/documents/compare', body, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 })).data;
  });
  const pick = (side) => (file) => { setFiles((f) => ({ ...f, [side]: file })); run.reset(); };
  const swap = () => { setFiles(({ before, after }) => ({ before: after, after: before })); run.reset(); };

  const r = run.data;
  const changes = r ? r.summary.changed + r.summary.added + r.summary.removed : 0;
  const shown = r ? r.clauses.filter((c) => (all || c.status !== 'same') && (!tag || c.tags.includes(tag))) : [];
  const countOf = (name) => r.clauses.filter((c) => c.tags.includes(name)).length;

  return (
    <GlassShell active={role === 'lawyer' ? '/lawyer/compare' : '/compare'} title={t('cmp.title')} subtitle={t('cmp.subtitle')} role={role}>
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        <form onSubmit={(e) => { e.preventDefault(); run.mutate(); }} style={{ ...card, padding: 'clamp(18px, 3vw, 26px)', marginBottom: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            <FilePick id="cmp-before" label={t('cmp.before')} file={files.before} onPick={pick('before')} />
            <FilePick id="cmp-after" label={t('cmp.after')} file={files.after} onPick={pick('after')} />
          </div>
          <p style={{ ...text2, marginTop: 12, fontSize: 13 }}>{t('cmp.formats')}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
            <button type="submit" disabled={!files.before || !files.after || run.isLoading} style={{ ...goldBtn, opacity: files.before && files.after ? 1 : 0.5 }}>{run.isLoading ? t('cmp.running') : t('cmp.run')}</button>
            {files.before && files.after ? <button type="button" onClick={swap} style={ghostBtn}>{t('cmp.swap')}</button> : <span style={{ ...text2, fontSize: 13, alignSelf: 'center' }}>{t('cmp.need')}</span>}
          </div>
          {run.isError && <p role="alert" style={{ ...text2, marginTop: 12, color: 'var(--error)' }}>{run.error.response?.data?.error || t('common.error')}</p>}
        </form>

        {!r && !run.isLoading && (
          <div aria-hidden="true" style={{ opacity: 0.75 }}>
            <p style={{ ...text2, fontSize: 13, margin: '8px 0 6px' }}>{t('cmp.sample')}</p>
            <ol className="redline">
              <li className="redline-changed">
                <div style={{ marginBottom: 4, fontSize: 13, color: 'var(--text2)' }}><strong style={{ fontWeight: 600 }} className="redline-mark">{t('cmp.changed')}</strong> {t('cmp.clause', { n: '3.2' })} · {t('cmp.tag_term')}</div>
                <p style={{ margin: 0, fontSize: 15, lineHeight: 1.65, color: 'var(--text)' }}>{t('cmp.sampleA')} <del>10</del> <ins>30</ins> {t('cmp.sampleB')}</p>
              </li>
            </ol>
          </div>
        )}

        {r && (
          <Section title={changes ? t('cmp.found', { n: changes }) : t('cmp.identical')} note={changes ? t('cmp.summary', r.summary) : null}>
            {changes > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
                <button type="button" aria-pressed={!tag} onClick={() => setTag('')} style={chip(!tag)}>{t('cmp.all')}</button>
                {TAGS.filter(countOf).map((name) => (
                  <button key={name} type="button" aria-pressed={tag === name} onClick={() => setTag(tag === name ? '' : name)} style={chip(tag === name)}>{t(`cmp.tag_${name}`)} · {countOf(name)}</button>
                ))}
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 36, marginLeft: 'auto', fontSize: 14, color: 'var(--text2)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} style={{ width: 18, height: 18, accentColor: 'var(--accent)' }} />{t('cmp.showSame')}
                </label>
              </div>
            )}
            {!changes && <p style={text2}>{t('cmp.identicalHint')}</p>}
            <ol className="redline">
              {shown.map((c, i) => (
                <li key={`${c.status}${c.num}${i}`} className={`redline-${c.status}`}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '2px 10px', marginBottom: 4, fontSize: 13, color: 'var(--text2)' }}>
                    {c.status !== 'same' && <strong style={{ fontWeight: 600 }} className="redline-mark">{t(`cmp.${c.status}`)}</strong>}
                    {c.num && <span>{t('cmp.clause', { n: c.num })}{c.oldNum && ` (${t('cmp.was', { n: c.oldNum })})`}</span>}
                    {c.tags.filter((x) => x !== 'number').map((x) => <span key={x}>{t(`cmp.tag_${x}`)}</span>)}
                  </div>
                  <p style={{ margin: 0, fontSize: 15, lineHeight: 1.65, color: 'var(--text)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                    {c.diff.map((d, k) => (d.op === 'same' ? <span key={k}>{d.text}</span> : d.op === 'del' ? <del key={k}>{d.text}</del> : <ins key={k}>{d.text}</ins>))}
                  </p>
                </li>
              ))}
            </ol>
            <p style={{ ...text2, marginTop: 20, fontSize: 13 }}>{t('cmp.note')}</p>
          </Section>
        )}
      </div>
    </GlassShell>
  );
};

export default ComparePage;
