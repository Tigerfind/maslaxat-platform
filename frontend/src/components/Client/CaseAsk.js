import React, { useRef, useState } from 'react';
import { useTranslation } from '../../i18n';

/**
 * «Спросить по делу» рядом с доской. Два вопроса доска отвечает сама и сразу (кто за кем стоит, чего не хватает),
 * два — ИИ по материалам дела. Ссылка в ответе открывает лист на доске.
 */
const CaseAsk = ({ onAsk, go, nameOf, who, chain }) => {
  const { t } = useTranslation();
  const [log, setLog] = useState([]); // { q } | { a, refs } | { error }
  const [busy, setBusy] = useState(false);
  const box = useRef(null);
  const scroll = () => requestAnimationFrame(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; });

  const local = {
    who: () => {
      if (!who.all.length) return { a: t('cases.askNoParties'), refs: [] };
      const heads = who.all.filter((p) => !who.inside.has(p.id));
      const lines = heads.map((p) => {
        const members = who.all.filter((m) => who.inside.get(m.id)?.to === p.id).map((m) => `${m.name} — ${who.inside.get(m.id).label || m.role}`);
        return `${p.name}${p.role ? ` (${p.role})` : ''}${members.length ? `: ${members.join('; ')}` : ''}`;
      });
      return { a: lines.join('\n'), refs: heads.map((p) => p.id).slice(0, 6) };
    },
    missing: () => {
      const gaps = chain.filter((e) => e.proof === 'missing');
      return gaps.length ? { a: `${t('cases.askMissingLead')}\n${gaps.map((e) => `— ${e.title}`).join('\n')}`, refs: gaps.map((e) => e.id).slice(0, 6) } : { a: t('cases.askNoGaps'), refs: [] };
    },
  };

  const send = async (question, key) => {
    const q = question.trim();
    if (!q || busy) return;
    setLog((l) => [...l, { q }]);
    scroll();
    if (local[key]) {
      const answer = local[key]();
      setLog((l) => [...l, answer]);
      if (answer.refs[0]) go(answer.refs[0]);
      scroll();
      return;
    }
    setBusy(true);
    try {
      const history = log.filter((m) => m.q || m.a).slice(-6).map((m) => (m.q ? { role: 'user', content: m.q } : { role: 'assistant', content: m.a }));
      const { text, refs } = await onAsk(q, history);
      setLog((l) => [...l, { a: text, refs: refs || [] }]);
      if (refs?.[0]) go(refs[0]);
    } catch (err) {
      setLog((l) => [...l, { error: err?.response?.data?.error || t('cases.askError') }]);
    } finally {
      setBusy(false);
      scroll();
    }
  };
  const submit = (e) => {
    e.preventDefault();
    const field = e.currentTarget.elements.question;
    send(field.value);
    field.value = '';
  };

  return (
    <aside className="chain-ask" aria-label={t('cases.askTitle')}>
      <div className="chain-ask-h">{t('cases.askTitle')}</div>
      <p className="chain-note">{t('cases.askNote')}</p>
      <div className="chain-ask-log" ref={box} aria-live="polite">
        {log.map((m, i) => (m.q ? <p key={i} className="chain-ask-q">{m.q}</p>
          : m.error ? <p key={i} className="chain-unsure">{m.error}</p>
            : (
              <div key={i} className="chain-ask-a">
                {m.a.split('\n').map((line, j) => <p key={j}>{line}</p>)}
                {m.refs.length > 0 && <p className="chain-ask-refs">{m.refs.map((id) => <button key={id} type="button" className="chain-link" onClick={() => go(id)}>{nameOf(id)}</button>)}</p>}
              </div>
            )))}
        {busy && <p className="chain-note">{t('cases.askWait')}</p>}
      </div>
      <div className="chain-ask-quick">
        {['who', 'duty', 'missing', 'refute'].map((k) => <button key={k} type="button" className="chain-link" disabled={busy} onClick={() => send(t(`cases.askQ_${k}`), k)}>{t(`cases.askQ_${k}`)}</button>)}
      </div>
      <form onSubmit={submit}>
        <textarea name="question" rows={2} maxLength={1000} placeholder={t('cases.askPlaceholder')} aria-label={t('cases.askPlaceholder')}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form.requestSubmit(); } }} />
        <button type="submit" className="chain-put" disabled={busy}>{t('cases.askSend')}</button>
      </form>
    </aside>
  );
};

export default CaseAsk;
