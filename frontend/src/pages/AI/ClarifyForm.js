import React, { useRef, useState } from 'react';
import { useTranslation } from '../../i18n';

/**
 * Готовые варианты из самого вопроса ИИ: «Срочный или бессрочный договор» → два варианта.
 * Только когда в пункте прямо стоит «или» и части короткие; иначе вариантов нет и человек пишет сам.
 */
export const choicesOf = (point) => {
  const parts = String(point || '').split(/\s*,\s*|\s+(?:или|yoki|ёки|or)\s+/i).map((x) => x.trim()).filter(Boolean);
  if (!/\s(?:или|yoki|ёки|or)\s/i.test(point) || parts.length < 2 || parts.length > 4 || parts.some((x) => x.length > 32)) return [];
  // общее слово в конце («срочный или бессрочный договор») остаётся у последнего варианта — так написал ИИ, не переставляем
  return parts.map((x) => x[0].toUpperCase() + x.slice(1));
};

/** Ответ на уточнения одним сообщением: «Пункт: значение» с новой строки, пустые пункты пропускаем. */
export const answerText = (points, values) => points.map((p, i) => [p, (values[i] || '').trim()]).filter(([, v]) => v).map(([p, v]) => `${p}: ${v}`).join('\n');

/**
 * ИИ просит уточнить — отвечаем прямо под его вопросом, в том же виде, что «Что делать» на листе ответа:
 * пункты на нити с ромбами (отвеченный ромб меняется так же, как отмеченный шаг), поле — строка для вписывания, как на бумаге.
 * Готовый вариант выбирается нажатием, своё — пишется в строке. Enter ведёт к следующему пункту, на последнем отправляет.
 */
export default function ClarifyForm({ points, onSend }) {
  const { t } = useTranslation();
  const [typed, setTyped] = useState({});
  const [picked, setPicked] = useState({});
  const fields = useRef([]);
  const values = Object.fromEntries(points.map((_, i) => [i, (typed[i] || '').trim() || picked[i] || '']));
  const filled = points.filter((_, i) => values[i]).length;
  return (
    // ai-answer: стили нити шагов написаны для листа ответа, форма стоит рядом с ним
    <form className="ai-answer ai-cell ai-clarify" onSubmit={(e) => { e.preventDefault(); if (filled) onSend(answerText(points, values)); }}>
      <h3>{t('ai.clarifyTitle')}{points.length > 1 && ` · ${t('ai.clarifyCount', { n: filled, of: points.length })}`}</h3>
      <ol className="ai-steps">
        {points.map((point, i) => {
          const choices = choicesOf(point);
          return (
            <li key={point} style={{ '--i': i }} className={values[i] ? 'done' : undefined}>
              <span className="ai-num" aria-hidden="true">{values[i] ? '✓' : i + 1}</span>
              <label>
                <b>{point}</b>
                {choices.length > 0 && (
                  <span className="ai-options">
                    {choices.map((c) => (
                      <button key={c} type="button" aria-pressed={picked[i] === c && !(typed[i] || '').trim()} onClick={() => { setPicked((was) => ({ ...was, [i]: was[i] === c ? '' : c })); setTyped((was) => ({ ...was, [i]: '' })); }}>{c}</button>
                    ))}
                  </span>
                )}
                <input
                  ref={(el) => { fields.current[i] = el; }} value={typed[i] || ''} onChange={(e) => setTyped((was) => ({ ...was, [i]: e.target.value }))}
                  placeholder={t(choices.length ? 'ai.clarifyOther' : 'ai.clarifyWrite')} enterKeyHint={i < points.length - 1 ? 'next' : 'send'}
                  onKeyDown={(e) => { if (e.key === 'Enter' && i < points.length - 1) { e.preventDefault(); fields.current[i + 1]?.focus(); } }}
                />
              </label>
            </li>
          );
        })}
      </ol>
      <div>
        <button type="submit" className="console-btn primary" disabled={!filled}>{t('ai.clarifySend')}</button>
        <small>{t('ai.clarifyPartial')}</small>
      </div>
    </form>
  );
}
