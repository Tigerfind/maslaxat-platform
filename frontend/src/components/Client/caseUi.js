// Раздел страницы без рамки и подложки: содержимое лежит на фоне, разделы отделяет тонкая линия сверху
export const card = { background: 'transparent', borderTop: '1px solid var(--border)', borderRadius: 0 };

const btn = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, padding: '0 20px',
  fontSize: 14, fontWeight: 500, borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit',
};
export const goldBtn = { ...btn, background: 'linear-gradient(135deg, var(--accent), var(--accent-dark))', color: 'var(--on-accent)', border: 'none' };
export const ghostBtn = { ...btn, background: 'transparent', color: 'var(--text)', border: '1px solid var(--border-strong)' };

// Цвет говорит то же, что и слово рядом: сильная позиция и мелкий риск — спокойные, слабая и высокий — тревожные
export const POSITION_COLOR = { strong: 'var(--success)', medium: 'var(--warning)', weak: 'var(--error)' };
export const RISK_COLOR = { high: 'var(--error)', medium: 'var(--warning)', low: 'var(--info)' };
export const PROOF_COLOR = { document: 'var(--success)', scan: 'var(--warning)', check: 'var(--warning)', words: 'var(--text3)', missing: 'var(--error)', drawn: 'var(--accent)' };
