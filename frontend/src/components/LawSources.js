import React from 'react';
import { ExpandMoreOutlined, OpenInNewOutlined } from '@mui/icons-material';
import { useTranslation } from '../i18n';
import { lawNumber } from './MarkdownMessage';

/** Статьи закона с полным текстом и ссылкой на lex.uz. Чего нет в базе — так и помечаем. */
// lang — язык ответа, под которым стоят статьи: подписи на нём, а о русском тексте закона сказано прямо
const LawSources = ({ sources = [], lang }) => {
  const { t: tr } = useTranslation();
  const t = (key) => tr(key, {}, lang);
  if (!sources.length) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
      {sources.map((s) => (s.missing ? (
        <div key={s.ref} style={{ padding: '11px 14px', border: '1px dashed var(--border-strong)', borderRadius: 'var(--radius)', fontSize: 13, color: 'var(--text2)', lineHeight: 1.5 }}>
          <b style={{ color: 'var(--text)', fontWeight: 600 }}>{s.ref}</b>: {t('cases.lawMissing')}
        </div>
      ) : (
        <details key={s.ref} data-law={lawNumber(s.ref)} className="law-src" style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--surface)' }}>
          <summary style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, padding: '9px 14px', cursor: 'pointer', listStyle: 'none', boxSizing: 'border-box' }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: 13, lineHeight: 1.45, color: 'var(--text2)', overflowWrap: 'anywhere' }}>
              <b style={{ color: 'var(--text)', fontWeight: 600 }}>{s.ref}</b>{s.title ? ` ${s.title}` : ''}
              {s.active === false && <span style={{ color: 'var(--error)' }}> ({t('cases.lawInactive')})</span>}
            </span>
            <ExpandMoreOutlined className="law-src-arrow" sx={{ fontSize: 20, color: 'var(--text3)' }} />
          </summary>
          <div style={{ padding: '2px 14px 14px' }}>
            {lang && lang !== 'ru' && <p style={{ margin: '0 0 8px', fontSize: 12.5, color: 'var(--text3)' }}>{t('cases.lawInRussian')}</p>}
            <div style={{ maxHeight: 280, overflowY: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14, lineHeight: 1.65, color: 'var(--text)' }}>{s.text}</div>
            <a href={s.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 12, fontSize: 13, color: 'var(--accent-dark)' }}>
              {t('cases.openLex')} <OpenInNewOutlined sx={{ fontSize: 15 }} />
            </a>
          </div>
        </details>
      )))}
    </div>
  );
};

export default LawSources;
