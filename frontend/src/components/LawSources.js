import React, { useEffect, useState } from 'react';
import { ExpandMoreOutlined, OpenInNewOutlined } from './UI/iconSet';
import { useTranslation } from '../i18n';
import { lawNumber } from './MarkdownMessage';

// Готовые пояснения этой страницы: карточку закрыли и открыли — второй раз не просим. Сбой не запоминаем, повторное раскрытие просит снова
const explained = new Map();

/** Пояснение одной нормы: просим сервер, когда карточку раскрыли. */
function Explain({ s, lang, explain, t }) {
  const key = `${s.ref}|${lang}`;
  const [state, setState] = useState(() => ({ text: explained.get(key) }));
  useEffect(() => {
    if (explained.has(key)) return undefined;
    let alive = true;
    explain(s.ref, lang).then((text) => { explained.set(key, text); if (alive) setState({ text }); }, () => alive && setState({ fail: true }));
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <section className="law-src-explain">
      <small>{t('cases.lawExplain')}</small>
      <p role="status" className={state.text ? undefined : 'law-src-busy'}>{state.text || t(state.fail ? 'cases.lawExplainFail' : 'cases.lawExplaining')}</p>
    </section>
  );
}

/**
 * Внутри раскрытой карточки: пояснение простыми словами на языке ответа (если дан explain), ниже русский официальный текст
 * с пометкой «оригинал». Оригинала нет — текст elex с пометкой «неофициальный перевод».
 */
export function LawBody({ s, lang = 'ru', explain, t, children }) {
  const heading = s.heading || (lang === 'ru' && s.original?.title);
  return (
    <>
      {s.head && heading && <p className="law-src-heading">{heading}</p>}
      {explain && <Explain s={s} lang={lang} explain={explain} t={t} />}
      {s.head && (s.original || s.unofficial) && <small className="law-src-label">{t(s.original ? 'cases.lawOriginal' : 'cases.lawUnofficial')}</small>}
      {!s.head && lang !== 'ru' && <small className="law-src-label">{t('cases.lawInRussian')}</small>}
      {s.original && lang !== 'ru' && <p className="law-src-orig" lang="ru">{s.original.ref}{s.original.title ? ` — ${s.original.title}` : ''}</p>}
      {children}
    </>
  );
}

/** Статьи закона с полным текстом и ссылкой на lex.uz. Шапка — коротко на языке ответа (head от сервера). Чего нет в базе — так и помечаем. */
// lang — язык ответа, под которым стоят статьи
const LawSources = ({ sources = [], lang, explain }) => {
  const { t: tr } = useTranslation();
  const t = (key) => tr(key, {}, lang);
  const [opened, setOpened] = useState([]);
  if (!sources.length) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, textAlign: 'left' }}>
      {sources.map((s) => (s.missing ? (
        <div key={s.ref} style={{ padding: '11px 14px', border: '1px dashed var(--border-strong)', borderRadius: 'var(--radius)', fontSize: 13, color: 'var(--text2)', lineHeight: 1.5 }}>
          <b style={{ color: 'var(--text)', fontWeight: 600 }}>{s.ref}</b>: {t('cases.lawMissing')}
        </div>
      ) : (
        <details key={s.ref} data-law={lawNumber(s.ref)} className="law-src" style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--surface)' }}
          onToggle={(e) => { const { open } = e.currentTarget; setOpened((was) => (open ? [...was, s.ref] : was.filter((x) => x !== s.ref))); }}>
          <summary style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, padding: '9px 14px', cursor: 'pointer', listStyle: 'none', boxSizing: 'border-box' }}>
            <span style={{ flex: 1, minWidth: 0, fontSize: 13.5, lineHeight: 1.45, color: 'var(--text)', fontWeight: 600, overflowWrap: 'anywhere' }}>
              {s.head || <>{s.ref}<span style={{ fontWeight: 400, color: 'var(--text2)' }}>{s.title ? ` ${s.title}` : ''}</span></>}
              {s.active === false && <span style={{ color: 'var(--error)', fontWeight: 400 }}> ({t('cases.lawInactive')})</span>}
            </span>
            <ExpandMoreOutlined className="law-src-arrow" sx={{ fontSize: 20, color: 'var(--text3)' }} />
          </summary>
          <div style={{ padding: '2px 14px 14px' }}>
            <LawBody s={s} lang={lang} explain={opened.includes(s.ref) ? explain : undefined} t={t}>
              <div lang={s.original ? 'ru' : undefined} style={{ maxHeight: 280, overflowY: 'auto', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: 14, lineHeight: 1.65, color: 'var(--text)' }}>{s.text}</div>
            </LawBody>
            {s.url && (
              <a href={s.url} target="_blank" rel="noopener noreferrer" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginTop: 12, fontSize: 13, color: 'var(--accent-dark)' }}>
                {t('cases.openLex')} <OpenInNewOutlined sx={{ fontSize: 15 }} />
              </a>
            )}
          </div>
        </details>
      )))}
    </div>
  );
};

export default LawSources;
