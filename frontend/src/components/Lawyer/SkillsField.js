import React, { useState } from 'react';

export const MAX_SKILLS = 15;

/** Добавляет навык: обрезает, не берёт пустое, повтор (без учёта регистра) и сверх MAX_SKILLS. */
export const addSkill = (list, raw) => {
  const skill = String(raw || '').trim().slice(0, 60);
  if (!skill || list.length >= MAX_SKILLS || list.some((s) => s.toLowerCase() === skill.toLowerCase())) return list;
  return [...list, skill];
};

// Навыки юриста своими словами: кнопка с × снимает, Enter или запятая добавляет, Backspace в пустом поле снимает последний
const SkillsField = ({ value = [], onChange, t, inputStyle }) => {
  const [draft, setDraft] = useState('');
  const commit = () => { onChange(addSkill(value, draft)); setDraft(''); };
  const full = value.length >= MAX_SKILLS;
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <span style={{ fontSize: 12.5, color: 'var(--text2)', fontWeight: 500 }}>{t('onboarding.lblSkills')}</span>
      {value.length > 0 && (
        <ul aria-label={t('onboarding.lblSkills')} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, listStyle: 'none', margin: 0, padding: 0 }}>
          {value.map((skill) => (
            <li key={skill} style={{ display: 'inline-flex', alignItems: 'center', gap: 2, minHeight: 36, padding: '0 4px 0 14px', borderRadius: 999, border: '1px solid var(--border)', color: 'var(--text)', fontSize: 13.5 }}>
              {skill}
              <button type="button" aria-label={t('onboarding.skillRemove', { skill })} onClick={() => onChange(value.filter((s) => s !== skill))}
                style={{ minWidth: 32, minHeight: 32, border: 0, background: 'transparent', color: 'var(--text3)', cursor: 'pointer', fontSize: 16, lineHeight: 1 }}>×</button>
            </li>
          ))}
        </ul>
      )}
      <input
        style={inputStyle}
        value={draft}
        disabled={full}
        maxLength={60}
        aria-label={t('onboarding.skillAdd')}
        placeholder={full ? t('onboarding.skillsFull', { n: MAX_SKILLS }) : t('onboarding.skillAdd')}
        onChange={(e) => setDraft(e.target.value.replace(/,/g, ''))}
        onBlur={() => draft.trim() && commit()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); commit(); }
          if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
        }}
      />
      <small style={{ fontSize: 12, color: 'var(--text3)' }}>{t('onboarding.skillsHint')}</small>
    </div>
  );
};

export default SkillsField;
