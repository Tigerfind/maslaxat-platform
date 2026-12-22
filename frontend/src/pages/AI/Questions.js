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

/** Текст elɘx до первого вопроса: сами вопросы стоят в карточке, вывод перед ними остаётся в ленте. */
export const introOf = (text, { question, questions }) => {
  const said = String(text || '');
  const at = [question, ...questions.map((q) => q.question)].map((q) => (q ? said.indexOf(q) : -1)).filter((n) => n >= 0);
  // вместе с вопросом уходит и его метка: «1. », «- », «**»
  return (at.length ? said.slice(0, Math.min(...at)).replace(/(^|\n)[\s>*#-]*(\d+[.)])?[\s*]*$/, '') : said).trim();
};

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

/**
 * Вопросы elɘx у поля ввода, как в приложении Claude: по одному, варианты — пронумерованными строками,
 * цифра на клавиатуре выбирает, Enter — дальше. После последнего ответа уходит одно сообщение.
 */
export function AskDock({ clarify, lang, onSend }) {
  const { t: tr } = useTranslation();
  const t = (key, params) => tr(key, params, lang);
  const { questions } = clarify;
  const [at, setAt] = useState(0);
  const [answers, setAnswers] = useState({});
  const own = useRef(null);
  const q = questions[at];
  const last = at === questions.length - 1;
  const next = (patch = {}) => {
    const all = { ...answers, ...patch };
    setAnswers(all);
    if (!last) { setAt(at + 1); return; }
    const text = answersText(questions, all);
    onSend(text || clarify.skip || t('ai.askNoAnswers'));
  };
  const pick = (o) => next({ [at]: o });
  const typed = answers[at] && !q.options.includes(answers[at]) ? answers[at] : '';
  return (
    <section className="ask-dock" aria-label={t('ai.clarifyTitle')} onKeyDown={(e) => {
      if (e.target.tagName === 'INPUT') return;
      const n = Number(e.key);
      if (n >= 1 && n <= q.options.length) { e.preventDefault(); pick(q.options[n - 1]); }
    }}>
      <header>
        <b>{q.question}</b>
        {questions.length > 1 && <span>{t('ai.askStep', { n: at + 1, of: questions.length })}</span>}
      </header>
      {q.why && <small className="ai-why">{q.why}</small>}
      <ol key={at}>
        {q.options.map((o, k) => (
          <li key={o} style={{ '--i': k }}>
            <button type="button" aria-pressed={answers[at] === o} onClick={() => pick(o)}>
              <i aria-hidden="true">{k + 1}</i>
              <span><b>{o}{q.recommended === o && <em>{t('ai.optRecommended')}</em>}</b>{q.hints?.[k] && <small>{q.hints[k]}</small>}</span>
            </button>
          </li>
        ))}
        <li style={{ '--i': q.options.length }}>
          <form onSubmit={(e) => { e.preventDefault(); next(typed ? { [at]: typed } : {}); }}>
            <i aria-hidden="true">{q.options.length + 1}</i>
            <input ref={own} value={typed} onChange={(e) => setAnswers((was) => ({ ...was, [at]: e.target.value }))}
              // длинный вопрос + клавиатура: карточка прокручивается сама, своё поле — последняя строка: пока оно в фокусе, держим карточку прокрученной до низа: она сжимается под клавиатуру не сразу
              onFocus={(e) => {
                const dock = e.currentTarget.closest('.ask-dock');
                if (!dock || !window.ResizeObserver) return;
                const follow = new ResizeObserver(() => { dock.scrollTop = dock.scrollHeight; });
                follow.observe(dock);
                e.currentTarget.addEventListener('blur', () => follow.disconnect(), { once: true });
              }}
              placeholder={t(q.options.length ? 'ai.clarifyOwnField' : 'ai.clarifyAnswerField')} aria-label={`${q.question}: ${t('ai.clarifyOwnField')}`} enterKeyHint={last ? 'send' : 'next'} />
            {typed && <button type="submit" className="console-btn primary">{t(last ? 'ai.clarifySend' : 'ai.askNext')}</button>}
          </form>
        </li>
      </ol>
      <footer>
        {at > 0 && <button type="button" onClick={() => setAt(at - 1)}>← {t('ai.askBack')}</button>}
        <button type="button" onClick={() => next({ [at]: '' })}>{t('ai.askSkip')}</button>
        {clarify.skip && <button type="button" onClick={() => onSend(clarify.skip)}>{clarify.skip}</button>}
      </footer>
    </section>
  );
}
