import React, { createContext, useContext, useState, useLayoutEffect } from 'react';
import translations from './translations';
import { latinize } from '../utils/uzLatin';

// Доступные языки
export const LANGUAGES = {
  ru: {
    code: 'ru',
    name: 'Русский',
    nativeName: 'Русский',
    flag: '🇷🇺',
  },
  // Узбекский по умолчанию — на новом алфавите (латиница): тексты берутся из uz и переводятся в латиницу на лету
  uzl: {
    code: 'uzl',
    name: 'Uzbek',
    nativeName: 'Oʻzbekcha',
    short: 'uz',
    flag: '🇺🇿',
  },
  uz: {
    code: 'uz',
    name: 'Uzbek (Cyrillic)',
    nativeName: 'Ўзбекча (кирилл)',
    short: 'ўз',
    flag: '🇺🇿',
  },
  en: {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    flag: '🇬🇧',
  },
};

// Пока человек не выбрал язык сам: узбекский браузер — узбекский сайт, любой другой — русский
const browserLanguage = () => (/^uz/i.test(navigator.language || '') ? 'uzl' : 'ru');

// Создаем контекст
const LanguageContext = createContext();

/**
 * Provider для управления языком приложения
 */
export const LanguageProvider = ({ children }) => {
  // Инициализируем язык из localStorage или по умолчанию
  const [choice, setLanguageState] = useState(() => {
    const saved = localStorage.getItem('language');
    // До появления латиницы «uz» значило просто «узбекский»: один раз переводим таких людей на новый алфавит.
    // Кто после этого сам выберет кириллицу — останется на ней.
    if (saved === 'uz' && !localStorage.getItem('language-script')) {
      localStorage.setItem('language-script', '1');
      return 'uzl';
    }
    // Русский раньше записывался сам при первом заходе, поэтому без отметки о выборе ему не верим
    const chosen = LANGUAGES[saved] && (saved !== 'ru' || localStorage.getItem('language-chosen'));
    return chosen ? saved : browserLanguage();
  });

  const latin = choice === 'uzl';
  // Для всего кода язык остаётся 'uz': даты, запросы и условия по языку не знают о письменности
  const language = latin ? 'uz' : choice;
  // до отрисовки, а не после: даты берут язык и письмо отсюда, иначе после переключения отстают на шаг
  document.documentElement.lang = latin ? 'uz-Latn' : language;

  // Сохраняем язык в localStorage при изменении
  useLayoutEffect(() => {
    localStorage.setItem('language', choice);
    if (choice === 'uz' || choice === 'uzl') localStorage.setItem('language-script', '1');
  }, [choice]);

  /**
   * Функция перевода
   * @param {string} key - Ключ перевода в формате 'section.key'
   * @param {object} params - Параметры для замены в строке
   * @returns {string} Переведенная строка
   */
  // as — показать строку на другом языке, чем интерфейс ('ru' | 'uz' | 'uzl' | 'en'): подписи под ответом ИИ на языке ответа
  const t = (key, params = {}, as) => {
    const [section, ...rest] = key.split('.');
    const translationKey = rest.join('.');

    // Ищем перевод
    const sectionTranslations = translations[section];
    if (!sectionTranslations) {
      console.warn(`Translation section not found: ${section}`);
      return key;
    }

    const languageTranslations = sectionTranslations[as === 'uzl' ? 'uz' : (as || language)];
    if (!languageTranslations) {
      console.warn(`Language not found in section ${section}: ${language}`);
      return key;
    }

    // Достаём перевод: сначала плоский ключ ('key'), затем вложенный путь
    // ('twoFA.title' → obj.twoFA.title) — чтобы работали секции с вложенными
    // объектами (login.twoFA.*, login.social.*). Обратная совместимость сохранена.
    const dig = (obj) => {
      if (!obj) return undefined;
      if (obj[translationKey] !== undefined) return obj[translationKey];
      return rest.reduce((o, k) => (o == null ? undefined : o[k]), obj);
    };
    let translation = dig(languageTranslations);
    if (translation === undefined) {
      // Попробуем найти в русском как fallback
      translation = dig(sectionTranslations['ru']);
      if (translation === undefined) {
        console.warn(`Translation not found: ${key}`);
        return key;
      }
    }

    // В латиницу переводится только наша подпись: подставленные слова людей (название дела, срока, имя) остаются как введены
    if (as ? as === 'uzl' : latin) translation = latinize(translation);

    // Заменяем параметры {{param}}
    if (params && typeof translation === 'string') {
      Object.keys(params).forEach((param) => {
        translation = translation.replace(
          new RegExp(`{{${param}}}`, 'g'),
          params[param]
        );
      });
    }

    return translation;
  };

  /**
   * Смена языка
   * @param {string} newLanguage - Код нового языка
   */
  const setLanguage = (newLanguage) => {
    if (LANGUAGES[newLanguage]) {
      localStorage.setItem('language-chosen', '1');
      setLanguageState(newLanguage);
    } else {
      console.warn(`Unknown language: ${newLanguage}`);
    }
  };

  /**
   * Получить информацию о текущем языке
   */
  const getCurrentLanguage = () => LANGUAGES[choice];

  /**
   * Получить список всех языков
   */
  const getAvailableLanguages = () => Object.values(LANGUAGES);

  const value = {
    language,
    uiLang: choice, // язык экрана, как его ждёт сервер: ru, uz, uzl, en
    latin, // узбекский на латинице: для текстов, которые идут мимо t()
    setLanguage,
    t,
    getCurrentLanguage,
    getAvailableLanguages,
    languages: LANGUAGES,
  };

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
};

/**
 * Хук для использования переводов
 * @returns {object} { language, setLanguage, t, getCurrentLanguage, getAvailableLanguages, languages }
 */
export const useTranslation = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useTranslation must be used within a LanguageProvider');
  }
  return context;
};

export default LanguageContext;
