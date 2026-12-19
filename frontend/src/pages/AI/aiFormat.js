/**
 * Утилиты для AI-ответов. Рендер markdown теперь делает components/MarkdownMessage
 * (react-markdown) — самописный renderRichText удалён как мёртвый код. Здесь остались:
 *  - stripMarkdown: плоский однострочный текст для заголовков бесед.
 */

// Убирает markdown-разметку для мест, где нужен ПЛОСКИЙ однострочный текст
// (заголовки бесед в сайдбаре): маркеры **/*, _, `, ~, #, >, и [текст](url) → текст.
export const stripMarkdown = (raw) => {
  if (!raw) return '';
  return String(raw)
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`~#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
};

// Похоже ли на настоящий спор, а не на общий вопрос: есть файл, или человек рассказывает подробно,
// или названы предмет спора и цифра (сумма, дата). Считает код, без модели: это только повод предложить досье.
const DISPUTE = /(договор|суд|иск|претензи|уволи|увольнен|долг|штраф|расписк|аренд|развод|алимент|наследств|зарплат|шартнома|даъво|ишдан|қарз|contract|court|lawsuit|fired|debt|salary)/i;
export const looksLikeDispute = (userTexts = []) => {
  const all = userTexts.join(' ');
  return all.includes('📎') || (userTexts.length >= 2 && all.length >= 200) || (DISPUTE.test(all) && /\d{2,}/.test(all));
};

// Название дела из первого вопроса: первая фраза, не длиннее 60 знаков
export const caseTitleFrom = (text = '') => {
  const first = stripMarkdown(text).split(/[.!?\n]/)[0].trim();
  return first.length > 60 ? `${first.slice(0, 57).trim()}…` : first;
};
