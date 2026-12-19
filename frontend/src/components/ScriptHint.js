import React from 'react';
import { useTranslation } from '../i18n';

/** Человек выбрал узбекский кириллицей, а пишет латиницей: предлагаем показать интерфейс его письмом. */
export default function ScriptHint({ text }) {
  const { language, getCurrentLanguage, setLanguage } = useTranslation();
  if (language !== 'uz' || getCurrentLanguage().code === 'uzl' || !/[a-z]{3,}/i.test(text) || /[а-яёўқғҳ]/i.test(text)) return null;
  return (
    <button type="button" lang="uz-Latn" onClick={() => setLanguage('uzl')}
      style={{ padding: 0, border: 0, background: 'none', font: 'inherit', fontSize: 13, color: 'var(--accent-dark)', textDecoration: 'underline dotted', textUnderlineOffset: 3, cursor: 'pointer' }}>
      Sayt ham lotin yozuvida boʻlsinmi?
    </button>
  );
}
