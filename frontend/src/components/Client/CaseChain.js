import React from 'react';
import { useTranslation } from '../../i18n';
import { PROOF_COLOR } from './caseUi';

const small = { margin: 0, fontSize: 13, lineHeight: 1.55, color: 'var(--text2)', overflowWrap: 'anywhere' };

/**
 * Цепочка дела: что случилось, откуда это известно и что из чего следует.
 * Нить сплошная там, где есть документ, пунктирная — где только слова, и рвётся там, где бумаги нет.
 */
const CaseChain = ({ chain, onAttach }) => {
  const { t } = useTranslation();
  const titles = Object.fromEntries(chain.map((e) => [e.id, e.title]));
  const jump = (id) => document.getElementById(`chain-${id}`)?.scrollIntoView({ block: 'center' });

  return (
    <ol className="case-chain">
      {chain.map((e) => {
        const missing = e.proof === 'missing';
        const place = e.source && [e.source.name, e.source.page && t('cases.page', { n: e.source.page })].filter(Boolean).join(', ');
        return (
          <li key={e.id} id={`chain-${e.id}`} className={`chain-${e.proof}`} style={{ '--proof': PROOF_COLOR[e.proof] }}>
            {e.date && <div style={{ ...small, fontVariantNumeric: 'tabular-nums' }}>{e.date}</div>}
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 500, lineHeight: 1.4, color: 'var(--text)', overflowWrap: 'anywhere' }}>{e.title}</h3>
            <p style={{ margin: '3px 0 0', fontSize: 15, lineHeight: 1.6, color: 'var(--text2)', overflowWrap: 'anywhere' }}>{e.text}</p>
            {e.from.map((f) => (
              <p key={f.id} style={{ ...small, marginTop: 4 }}>
                {t('cases.follows')} <button type="button" className="chain-link" onClick={() => jump(f.id)}>{titles[f.id]}</button>: {f.why}
              </p>
            ))}
            <div style={{ ...small, marginTop: 6, color: 'var(--text)' }}>
              <span style={{ color: PROOF_COLOR[e.proof], fontWeight: 600 }}>{t(`cases.proof_${e.proof}`)}</span>{place && `: ${place}`}
              {missing && onAttach && <button type="button" className="chain-link" style={{ marginLeft: 10 }} onClick={onAttach}>{t('cases.attachHere')}</button>}
            </div>
            {e.quote && (
              <details style={{ marginTop: 2 }}>
                <summary style={{ ...small, cursor: 'pointer', padding: '6px 0' }}>{t('cases.showQuote')}</summary>
                <blockquote style={{ margin: '2px 0 0', fontSize: 14, lineHeight: 1.7, color: 'var(--text)', overflowWrap: 'anywhere' }}>«{e.quote}»</blockquote>
              </details>
            )}
          </li>
        );
      })}
    </ol>
  );
};

export default CaseChain;
