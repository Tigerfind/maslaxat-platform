import React from 'react';
import { useTranslation } from '../../i18n';

const PARTS = [['points', 'ul'], ['dates', 'ul'], ['todo', 'ol'], ['questions', 'ul'], ['relevantLaws', 'ul']];
const text = { margin: '6px 0 0', fontSize: 14.5, lineHeight: 1.55, color: 'var(--text)', overflowWrap: 'anywhere' };

/** Справки elex по документу (из бота): свёрнуты под строкой документа, одинаково у клиента и у юриста. */
const DocNotes = ({ notes }) => {
  const { t } = useTranslation();
  if (!notes?.length) return null;
  return (
    <div style={{ flex: '1 1 100%', margin: '0 0 6px' }}>
      {notes.map((n) => (
        <details key={n.purpose}>
          <summary style={{ cursor: 'pointer', minHeight: 32, display: 'flex', alignItems: 'center', fontSize: 14, color: 'var(--accent-dark, var(--accent))' }}>
            {t('docNote.title')} · {t(`docNote.purpose_${n.purpose}`)}
          </summary>
          <div style={{ margin: '2px 0 8px 3px', paddingLeft: 14, borderLeft: '1px solid var(--border)' }}>
            {n.summary && <p style={{ ...text, whiteSpace: 'pre-wrap' }}>{n.summary}</p>}
            {PARTS.filter(([k]) => n[k]?.length).map(([k, List]) => (
              <div key={k} style={{ marginTop: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text2)' }}>{t(`docNote.${k === 'relevantLaws' ? 'laws' : k}`)}</div>
                <List style={{ ...text, paddingLeft: 20, marginTop: 2 }}>{n[k].map((x) => <li key={x}>{x}</li>)}</List>
              </div>
            ))}
            <p style={{ ...text, fontSize: 12.5, color: 'var(--text3)', marginTop: 10 }}>{t('docNote.by')}</p>
          </div>
        </details>
      ))}
    </div>
  );
};

export default DocNotes;
