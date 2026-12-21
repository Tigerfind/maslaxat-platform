import { useRef, useState } from 'react';
import { useTranslation } from '../../i18n';

/** Одно сообщение для ИИ: по строке «вопрос — ответ»; вопросы без ответа пропускаем. */
export const answersText = (questions, answers) => questions
  .map((q, i) => [q.question, (answers[i] || '').trim()])
  .filter(([, a]) => a)
  .map(([q, a]) => `${q} — ${a}`)
  .join('\n');

/** Обратно из сообщения: только сами ответы — для свёрнутой строки «Вы ответили: …». */
export const answersOf = (text) => String(text || '').split('\n').map((line) => line.split(' — ').pop().trim()).filter(Boolean);

/**
 * Вопросы перед документом: все сразу в одной карточке, ответы остаются внутри неё.
 * Наружу уходит одно сообщение; «без ответов» — обычным текстом.
 */
export default function Questions({ clarify, lang, onSend }) {
  const { t: tr } = useTranslation();
  const t = (key, params) => tr(key, params, lang);
  const [answers, setAnswers] = useState({});
  const fields = useRef([]);
  const set = (i, v) => setAnswers((was) => ({ ...was, [i]: v }));
  const { questions } = clarify;
  const text = answersText(questions, answers);
  const filled = questions.filter((_, i) => (answers[i] || '').trim()).length;
  return (
    // тот же вид, что у ClarifyForm: пункты на нити, отвеченный ромб меняется на галочку
    <form className="ai-answer ai-cell ai-clarify" onSubmit={(e) => { e.preventDefault(); if (text) onSend(text); }}>
      <h3>{t('ai.clarifyTitle')}{questions.length > 1 && ` · ${t('ai.clarifyCount', { n: filled, of: questions.length })}`}</h3>
      <ol className="ai-steps">
        {questions.map((q, i) => {
          const own = answers[i] && !q.options.includes(answers[i]) ? answers[i] : '';
          return (
            <li key={q.question} style={{ '--i': i }} className={(answers[i] || '').trim() ? 'done' : undefined}>
              <span className="ai-num" aria-hidden="true">{(answers[i] || '').trim() ? '✓' : i + 1}</span>
              <fieldset>
                <legend>{q.question}</legend>
                {q.why && <small className="ai-why">{q.why}</small>}
                {q.options.length > 0 && (
                  // с пояснениями варианты идут строками: название, ниже — что это и чем хорошо; совет elɘx отмечен
                  <div className={q.hints ? 'ai-options ai-options-rich' : 'ai-options'}>
                    {q.options.map((o, k) => (
                      <button key={o} type="button" aria-pressed={answers[i] === o} className={q.recommended === o ? 'ai-rec' : undefined} onClick={() => set(i, answers[i] === o ? '' : o)}>
                        <b>{o}{q.recommended === o && <em>{t('ai.optRecommended')}</em>}</b>
                        {q.hints?.[k] && <span>{q.hints[k]}</span>}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  ref={(el) => { fields.current[i] = el; }} value={own} onChange={(e) => set(i, e.target.value)}
                  placeholder={t(q.options.length ? 'ai.clarifyOwnField' : 'ai.clarifyAnswerField')} aria-label={`${q.question}: ${t(q.options.length ? 'ai.clarifyOwnField' : 'ai.clarifyAnswerField')}`}
                  enterKeyHint={i < questions.length - 1 ? 'next' : 'send'}
                  onKeyDown={(e) => { if (e.key === 'Enter' && i < questions.length - 1) { e.preventDefault(); fields.current[i + 1]?.focus(); } }}
                />
              </fieldset>
            </li>
          );
        })}
      </ol>
      <div>
        <button type="submit" className="console-btn primary" disabled={!text}>{t('ai.clarifySend')}</button>
        {clarify.skip && <button type="button" className="ai-skip" onClick={() => onSend(clarify.skip)}>{clarify.skip}</button>}
      </div>
    </form>
  );
}
