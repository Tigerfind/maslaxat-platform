import React, { useState } from 'react';
import MarkdownMessage from '../../components/MarkdownMessage';
import { accent } from './aiFormat';
import { useTranslation } from '../../i18n';
import { uzLocale } from '../../utils/uzLatin';
import { draftKind, onlyAsks, riskGroups } from './answerBlocks';

const LEVELS = ['high', 'medium', 'low'];
// Уровень — состояние нити, читается без цвета: рвётся, завязалась узлом, закреплена.
const SIGNS = {
  high: <path d="M2 10h5l2-3M7 10l2 3M13 10h5" />,
  medium: <path d="M2 10h6c4 0 4-5 2-5s-2 5 2 5h6" />,
  low: <><path d="M2 10h9" /><path d="M14.5 6.5 18 10l-3.5 3.5L11 10z" fill="currentColor" /></>,
};
const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
const words = (x) => cap(x.replace(/\*\*/g, '')); // здесь текст идёт без вёрстки, звёздочки были бы видны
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

export default function AnswerSheet({ blocks: b, md, lang, doneKey, onOption, onBook, onDraft, onRemind, onStepDone, paper }) {
  const { t: tr } = useTranslation();
  const t = (key, params) => tr(key, params, lang);
  const text = (value) => <MarkdownMessage {...md} text={accent(value)} />;
  const levels = t('ai.levels');
  const risks = riskGroups(b.risks);
  const fields = t('ai.fields');
  const [done, toggle] = useDone(doneKey);
  const [reminded, setReminded] = useState([]);
  // в ленту уходит вопрос вместе с ответом: голое «сокращение штата» потом не прочесть
  const answer = (v) => onOption(`${b.clarify.question} — ${v}`);
  // вопрос ИИ стоит в конце: не вклинивается в текст, который уже читают, и ближе к полю ввода
  const ask = b.clarify && (
    <section className="ai-cell">
      <h3>{t('ai.clarifyTitle')}</h3>
      <p className="ai-ask">{b.clarify.question}</p>
      <div className="ai-options">
        {b.clarify.options.map((o) => <button key={o} type="button" disabled={!onOption} onClick={() => answer(o)}>{cap(o)}</button>)}
      </div>
      {/* свой вариант — тут же, не уходя в нижнее поле */}
      {onOption && (
        <form className="ai-own" onSubmit={(e) => { e.preventDefault(); const v = new FormData(e.currentTarget).get('own').trim(); if (v) answer(v); }}>
          <input name="own" placeholder={t('ai.clarifyOwnField')} aria-label={t('ai.clarifyOwnField')} enterKeyHint="send" />
          <button type="submit" className="thread-action">{t('ai.clarifySend')}</button>
        </form>
      )}
    </section>
  );
  return (
    <div className="ai-sheet">
      {!onlyAsks(b) && <div className={`ai-verdict${String(b.verdict).length > 130 ? ' long' : ''}`}>{text(b.verdict)}</div>}
      {/* paper — строка документа: сам текст открывается листом, в печать беседы он идёт целиком */}
      {paper}
      {b.why && <div className={paper ? 'ai-why print-only' : 'ai-why'}>{text(b.why)}</div>}
      {b.example && (
        <details className="ai-fold" open={wide()}>
          <summary>{t('ai.cellExample')}</summary>
          <div>{text(b.example)}</div>
        </details>
      )}
      {b.risks && [['cellRisks', risks.threats], ['cellSupport', risks.support]].map(([title, list]) => list.length > 0 && (
        <section key={title} className="ai-cell">
          <h3>{t(`ai.${title}`)}</h3>
          {list.map((r, i) => {
            const level = LEVELS.includes(r.level) ? r.level : 'medium';
            const label = levels[LEVELS.indexOf(level)];
            const low = level === 'low';
            return (
              <div key={i} className="ai-risk" style={{ '--i': i }} data-level={level}>
                {/* в группе «опора» подпись уровня уже в заголовке, поэтому там её читает только знак */}
                <svg className="ai-risk-sign" viewBox="0 0 20 20" {...(low ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}>{SIGNS[level]}</svg>
                <div>
                  {!low && <span className="ai-risk-lv">{label}</span>}
                  <b>{words(r.what)}</b>
                  {r.text && <p>{words(r.text)}</p>}
                  {r.threat && <p><i>{t(low ? 'ai.gives' : 'ai.threat')}</i>{words(r.threat)}</p>}
                  {r.fix && <p className="ai-act"><i>{t(low ? 'ai.keep' : 'ai.fix')}</i>{words(r.fix)}</p>}
                </div>
              </div>
            );
          })}
        </section>
      ))}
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
      {ask}
    </div>
  );
}
