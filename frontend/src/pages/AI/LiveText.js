import React, { useEffect, useRef, useState } from 'react';
import MarkdownMessage from '../../components/MarkdownMessage';

const STEP = 8; // знаков за шаг: ответ в тысячу знаков появляется секунды за четыре

// оборванное на полуслове **выделение** закрываем, чтобы звёздочки не мелькали в тексте
const closeBold = (part) => ((part.match(/\*\*/g) || []).length % 2 ? `${part}**` : part);

/** Только что пришедший ответ появляется словами, как набираемый текст. Нажатие показывает его целиком. */
export default function LiveText({ text, onDone, follow = true, ...rest }) {
  const still = useRef(Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)).current;
  const [n, setN] = useState(still ? text.length : 0);
  const end = useRef(null);
  const done = n >= text.length;
  useEffect(() => {
    if (done) { onDone?.(); return undefined; }
    const id = setTimeout(() => {
      const next = text.indexOf(' ', n + STEP);
      setN(next < 0 ? text.length : next);
      if (follow) end.current?.scrollIntoView?.({ block: 'nearest' });
    }, 28);
    return () => clearTimeout(id);
  }, [n, done]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div onClick={() => setN(text.length)} aria-busy={!done}>
      <MarkdownMessage text={done ? text : closeBold(text.slice(0, n))} {...rest} />
      {!done && <span className="ai-caret" aria-hidden="true" />}
      <span ref={end} />
    </div>
  );
}
