import React, { useState } from 'react';
import MarkdownMessage from '../../components/MarkdownMessage';
import { useTranslation } from '../../i18n';
import { uzLocale } from '../../utils/uzLatin';
import { draftKind, onlyAsks } from './answerBlocks';

const LEVELS = ['high', 'medium', 'low'];
const FIELDS = ['where', 'docs', 'term', 'payment', 'basis'];
const wide = () => Boolean(window.matchMedia?.('(min-width: 601px)').matches);
// дату только показываем на языке ответа; если пришла не дата — оставляем как прислано
const day = (iso, lang) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleDateString(lang === 'ru' ? 'ru-RU' : lang === 'en' ? 'en-GB' : uzLocale(), { day: 'numeric', month: 'long' });
};

/**
 * Ответ ИИ одним листом: вывод крупно, почему, затем ячейки — у каждой своё место (pages/AI/answerBlocks.js).
 * Ячейка без данных не рисуется. Подписи — на языке ответа (lang), тексты движка выводятся как данные.
 */
// Отметки «сделано» у шагов: к ответу возвращаются как к списку дел.
// shortcut: хранится в браузере этого устройства (localStorage), на другом устройстве отметок нет — перенести на сервер, если попросят.
const useDone = (key) => {
  const [done, setDone] = useState(() => { try { return JSON.parse((key && localStorage.getItem(key)) || '[]'); } catch { return []; } });
  return [done, (i) => setDone((was) => {
    const next = was.includes(i) ? was.filter((x) => x !== i) : [...was, i];
    if (key) localStorage.setItem(key, JSON.stringify(next));
    return next;
  })];
};

export default function AnswerSheet({ blocks: b, md, lang, doneKey, onOption, onBook, onDraft, onRemind, onStepDone }) {
  const { t: tr } = useTranslation();
  const t = (key, params) => tr(key, params, lang);
  const text = (value) => <MarkdownMessage {...md} text={String(value)} />;
  const levels = t('ai.levels');
  const fields = t('ai.fields');
  const [done, toggle] = useDone(doneKey);
  const [reminded, setReminded] = useState([]);
  // в ленту уходит вопрос вместе с ответом: голое «сокращение штата» потом не прочесть
  const answer = (v) => onOption(`${b.clarify.question} — ${v}`);
  return (
    <div className="ai-sheet">
      {!onlyAsks(b) && <div className="ai-verdict">{text(b.verdict)}</div>}
      {b.clarify && (
        <section className="ai-cell">
          <h3>{t('ai.clarifyTitle')}</h3>
          <p className="ai-ask">{b.clarify.question}</p>
          <div className="ai-options">
            {b.clarify.options.map((o) => <button key={o} type="button" disabled={!onOption} onClick={() => answer(o)}>{o}</button>)}
          </div>
          {/* свой вариант — тут же, не уходя в нижнее поле */}
          {onOption && (
            <form className="ai-own" onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('own').trim(); if (v) answer(v); }}>
              <input name="own" placeholder={t('ai.clarifyOwnField')} aria-label={t('ai.clarifyOwnField')} enterKeyHint="send" />
              <button type="submit" className="thread-action">{t('ai.clarifySend')}</button>
            </form>
          )}
        </section>
      )}
      {b.why && <div className="ai-why">{text(b.why)}</div>}
      {b.example && (
        <details className="ai-fold" open={wide()}>
          <summary>{t('ai.cellExample')}</summary>
          <div>{text(b.example)}</div>
        </details>
      )}
      {b.risks && (
        <section className="ai-cell">
          <h3>{t('ai.cellRisks')}</h3>
          {b.risks.map((r, i) => (
            <div key={i} className="ai-risk" style={{ '--i': i }} data-level={LEVELS.includes(r.level) ? r.level : 'medium'}>
              <div>
                <b>{levels[LEVELS.indexOf(r.level)] ?? levels[1]}</b>
                <b>{r.what}</b>
                {r.threat && <span>{r.level === 'low' ? r.threat : `${t('ai.threat')}: ${r.threat}`}</span>}
                {r.fix && <div>{t('ai.fix')}: {r.fix}</div>}
              </div>
            </div>
          ))}
        </section>
      )}
      {b.steps && (
        <section className="ai-cell">
          <h3>{t('ai.cellSteps')}{done.length > 0 && ` · ${t('ai.stepsDone', { n: done.length, of: b.steps.length })}`}</h3>
          <ol className="ai-steps">
            {b.steps.map((s, i) => {
              const rows = FIELDS.map((k, n) => [fields[n], s[k]]).filter(([, v]) => v);
              return (
                <li key={i} style={{ '--i': i }} className={done.includes(i) ? 'done' : undefined}>
                  <button type="button" className="ai-num" aria-pressed={done.includes(i)} aria-label={t('ai.stepMark', { n: i + 1 })} title={t('ai.stepMark', { n: i + 1 })} onClick={() => { if (!done.includes(i)) onStepDone?.(s.title); toggle(i); }}>{done.includes(i) ? '✓' : i + 1}</button>
                  <div style={rows.length ? { fontWeight: 600 } : undefined}>{text(s.title)}</div>
                  {rows.length > 0 && <dl>{rows.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{text(v)}</dd></React.Fragment>)}</dl>}
                  {onDraft && draftKind(s) && !done.includes(i) && <button type="button" className="ai-pill" onClick={() => onDraft(draftKind(s))}>{t('ai.draftDoc')}</button>}
                </li>
              );
            })}
          </ol>
          {done.length === b.steps.length && (
            <div className="ai-alldone" role="status">
              <span>{t('ai.allDone')}</span>
              {onOption && <button type="button" className="ai-pill" onClick={() => onOption(t('ai.allDoneAsk'))}>{t('ai.allDoneNext')}</button>}
              {onBook && !b.lawyer && <button type="button" className="ai-pill" onClick={() => onBook()}>{t('ai.bookByTopic')}</button>}
            </div>
          )}
        </section>
      )}
      {b.deadlines && (
        <section className="ai-cell">
          <h3>{t('ai.cellDeadlines')}</h3>
          {b.deadlines.map((d, i) => (
            <div key={i} className="ai-deadline">
              <i aria-hidden="true" />
              <div>
                <b>{day(d.date, lang)}</b>
                {d.what && <div>{d.what}</div>}
                {d.ifMissed && <span>{t('ai.ifMissed')}: {d.ifMissed}</span>}
              </div>
              {onRemind && (
                <button
                  type="button" className="console-btn" disabled={reminded.includes(i)} style={{ marginLeft: 'auto', alignSelf: 'center' }}
                  onClick={() => onRemind(d).then(() => setReminded((was) => [...was, i])).catch(() => {})}
                >{t(reminded.includes(i) ? 'ai.reminded' : 'ai.remind')}</button>
              )}
            </div>
          ))}
        </section>
      )}
      {b.changes && (
        <details className="ai-fold" open={wide()}>
          <summary>{b.changes.title}</summary>
          <ul>{b.changes.items.map((x) => <li key={x}>{text(x)}</li>)}</ul>
        </details>
      )}
      {b.unverified && (
        <details className="ai-fold">
          <summary>{t('ai.cellCheck', { n: b.unverified.length })}</summary>
          <ul>{b.unverified.map((x) => <li key={x}>{x}</li>)}</ul>
        </details>
      )}
      {b.lawyer && onBook && (
        <section className="ai-cell">
          <p style={{ marginBottom: 12 }}>{b.lawyer.reason}</p>
          <button type="button" className="console-btn primary" onClick={() => onBook(b.lawyer.specialization)}>{t('ai.bookByTopic')}</button>
        </section>
      )}
    </div>
  );
}
