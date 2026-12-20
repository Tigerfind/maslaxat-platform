import React, { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import './markdown.css';

/**
 * Безопасный рендер markdown из ответа AI (жирный, курсив, заголовки, вложенные
 * списки, ссылки, код, таблицы GFM). Заменяет самописный renderRichText, который
 * покрывал только **жирный**+списки и «ломал» остальной markdown в литеральные
 * символы — критично для реальных ответов Claude.
 *
 * БЕЗОПАСНОСТЬ: сырой HTML НЕ рендерится — rehype-raw не подключён, плюс skipHtml
 * (HTML-теги из текста модели отбрасываются, не исполняются как разметка).
 * URL санитайзятся react-markdown по умолчанию (javascript:/data: блокируются).
 */
const components = { // вид — в markdown.css; заголовки модели встают под заголовок страницы
  h1: ({ children }) => <h3>{children}</h3>,
  h2: ({ children }) => <h3>{children}</h3>,
  h3: ({ children }) => <h4>{children}</h4>,
  a: ({ href, children }) => {
    // react-markdown уже нейтрализует опасные протоколы (javascript:void(0)); на всякий
    // случай полностью убираем href с javascript:/data:/vbscript: — ссылка становится
    // инертной, без предупреждения React о javascript:-URL.
    const safe = href && !/^\s*(javascript|data|vbscript):/i.test(href) ? href : undefined;
    return <a href={safe} target="_blank" rel="noopener noreferrer">{children}</a>;
  },
  table: ({ children }) => <div className="md-table" tabIndex={0}><table>{children}</table></div>,
};

// Номер статьи из «ст. 13», «ст.150», «статья 18»: по нему ярлык в тексте находит статью под ответом.
export const lawNumber = (ref) => (String(ref || '').match(/ст(?:атья|атьи|атье|\.)\s*(\d+(?:-\d+)?)/i) || [])[1] || null;

// «ст. 13», «Article 13», «13-modda», «13-модда» в тексте становится ссылкой #law-13, но только для статей, текст которых у нас есть.
const CITE = /(?<![[\p{L}\d-])(?:(?:ст\.|стать\p{L}+|articles?|art\.)\s?(\d+(?:-\d+)?)(?![\d-])|(\d+(?:-\d+)?)\s?-?\s?(?:модда|modda)\p{L}*)/giu;
export const markCites = (text, numbers) => (numbers.length
  ? String(text).replace(CITE, (hit, a, b) => (numbers.includes(a || b) ? `[${hit}](#law-${a || b})` : hit))
  : String(text));

/**
 * cites — номера статей, чей текст показан под ответом; onCite(n) раскрывает нужную.
 * Без них текст рендерится как раньше.
 */
export default function MarkdownMessage({ text, cites = [], onCite }) {
  const withCites = useMemo(() => ({
    ...components,
    a: ({ href, children, ...props }) => (href?.startsWith('#law-') && onCite
      ? <button type="button" className="law-cite" onClick={() => onCite(href.slice(5))}>{children}</button>
      : components.a({ href, children, ...props })),
  }), [onCite]);
  if (!text) return null;
  return (
    <ReactMarkdown className="md" remarkPlugins={[remarkGfm]} components={onCite ? withCites : components} skipHtml>
      {onCite ? markCites(text, cites) : String(text)}
    </ReactMarkdown>
  );
}
