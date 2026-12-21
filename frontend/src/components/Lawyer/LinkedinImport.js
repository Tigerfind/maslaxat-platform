import React, { useRef, useState } from 'react';
import { useTranslation } from '../../i18n';
import './onboarding.css';

// Что взяли из PDF LinkedIn — строками, чтобы юрист видел, что перепечатывать не надо, и что осталось вписать самому.
export const takenRows = (before, after, t) => {
  const grew = (key) => (after[key]?.length || 0) - (before[key]?.length || 0);
  const rows = [];
  if (!before.professionalTitle && after.professionalTitle) rows.push(t('liImport.title', { v: after.professionalTitle }));
  if (!before.description && after.description) rows.push(t('liImport.about'));
  if (!before.location && after.location) rows.push(t('liImport.city', { v: after.location }));
  if (!Number(before.experience) && Number(after.experience)) rows.push(t('liImport.years', { n: after.experience }));
  // по критике: не только число, а что именно взяли — юрист сверяет глазами
  const names = (key, field) => after[key].slice(before[key]?.length || 0).map((row) => row[field] || row.title).filter(Boolean).slice(0, 3).join(', ');
  if (grew('experiences')) rows.push(`${t('liImport.jobs', { n: grew('experiences') })} — ${names('experiences', 'organization')}`);
  if (grew('educations')) rows.push(`${t('liImport.edu', { n: grew('educations') })} — ${names('educations', 'university')}`);
  if (grew('certificates')) rows.push(t('liImport.certs', { n: grew('certificates') }));
  if (grew('skills')) rows.push(t('liImport.skills', { n: grew('skills') }));
  if (grew('specializations')) rows.push(t('liImport.specs', { n: grew('specializations') }));
  if (grew('languages')) rows.push(t('liImport.langs', { n: grew('languages') }));
  return rows;
};

/** Перенос профиля из LinkedIn: открыть свой профиль → «Сохранить в PDF» → бросить файл сюда. Импорт можно отменить. */
export default function LinkedinImport({ busy, result, onFile, onUndo }) {
  const { t } = useTranslation();
  const input = useRef(null);
  const [over, setOver] = useState(false);
  const drop = (event) => {
    event.preventDefault(); setOver(false);
    const file = [...(event.dataTransfer?.files || [])].find((f) => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
    if (file) onFile(file);
  };
  return (
    <section className={`li-import${over ? ' is-over' : ''}`} aria-busy={busy}
      onDragOver={(event) => { event.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={drop}>
      <h2>{t('liImport.head')}</h2>
      {!result && <ol className="li-steps">
        <li><span>{t('liImport.step1')}</span>
          <a href="https://www.linkedin.com/in/me/" target="_blank" rel="noopener noreferrer">{t('liImport.open')}</a></li>
        <li><span>{t('liImport.step2')}</span></li>
        <li><span>{t('liImport.step3')}</span>
          <button type="button" disabled={busy} onClick={() => input.current?.click()}>{t(busy ? 'liImport.reading' : 'liImport.pick')}</button>
          <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(event) => { const f = event.target.files?.[0]; event.target.value = ''; if (f) onFile(f); }} /></li>
      </ol>}
      {!result && <p className="li-private">{t('liImport.private')}</p>}
      {busy && <span className="oauth-back-line" aria-hidden="true" />}
      {result && <div role="status" className="li-result">
        {result.rows.length ? <>
          <p>{t('liImport.took')}</p>
          <ul>{result.rows.map((row) => <li key={row}>{row}</li>)}</ul>
        </> : <p>{t('liImport.nothing')}</p>}
        <p className="li-left">{t('liImport.left')}</p>
        <div className="li-acts">
          <button type="button" onClick={() => input.current?.click()}>{t('liImport.again')}</button>
          {result.rows.length > 0 && <button type="button" onClick={onUndo}>{t('liImport.undo')}</button>}
          <input ref={input} type="file" accept="application/pdf,.pdf" hidden onChange={(event) => { const f = event.target.files?.[0]; event.target.value = ''; if (f) onFile(f); }} />
        </div>
      </div>}
    </section>
  );
}
