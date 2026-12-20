import { useState } from 'react';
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
  const set = (i, v) => setAnswers((was) => ({ ...was, [i]: v }));
  const text = answersText(clarify.questions, answers);
  return (
    <form className="ai-cell ai-questions" onSubmit={(e) => { e.preventDefault(); if (text) onSend(text); }}>
      {clarify.questions.map((q, i) => {
        const own = answers[i] && !q.options.includes(answers[i]) ? answers[i] : '';
        return (
          <fieldset key={q.question}>
            <legend className="ai-ask">{q.question}</legend>
            {q.options.length > 0 && (
              <div className="ai-options">
                {q.options.map((o) => <button key={o} type="button" aria-pressed={answers[i] === o} onClick={() => set(i, answers[i] === o ? '' : o)}>{o}</button>)}
              </div>
            )}
            <input value={own} onChange={(e) => set(i, e.target.value)} placeholder={t(q.options.length ? 'ai.clarifyOwnField' : 'ai.clarifyAnswerField')} aria-label={`${q.question}: ${t('ai.clarifyOwnField')}`} enterKeyHint="next" />
          </fieldset>
        );
      })}
      <div className="ai-questions-send">
        <button type="submit" className="console-btn primary" disabled={!text}>{t('ai.clarifySend')}</button>
        {clarify.skip && <button type="button" className="ai-pill" onClick={() => onSend(clarify.skip)}>{clarify.skip}</button>}
      </div>
    </form>
  );
}
