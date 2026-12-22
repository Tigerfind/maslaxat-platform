import { isNative } from './native';

/*
  Согласие на передачу данных ИИ (App Store 5.1.2(i)): в приложении первый запрос к ИИ ждёт ответа человека.
  Сайт не меняем: требование магазина, а гостевой разбор на главной без лишнего шага.
*/
const KEY = 'ai-consent.v1'; // сменились получатели или состав данных — новая версия, спросим снова

// Запросы, которые несут к ИИ текст, переписку, описание дела или файлы человека
export const AI_REQUEST = /\/(ai\/chat\/message|ai\/guest|ai-chat\/message|ai-chat\/conversations\/[^/]+\/compact|analyze|board\/ask|words|ai-check|ai-analysis|profile\/linkedin-pdf)$|^\/?drafts\/?$/;

export const hasAiConsent = () => !isNative() || localStorage.getItem(KEY) === '1';

let waiting = null; // одно окно на все запросы, что пришли разом
/** Показывает экран согласия (его рисует <AiConsent />) и ждёт ответа: true — согласен */
export const askAiConsent = () => {
  if (hasAiConsent()) return Promise.resolve(true);
  waiting ||= new Promise((resolve) => {
    window.dispatchEvent(new CustomEvent('ai-consent:ask', { detail: (yes) => {
      if (yes) localStorage.setItem(KEY, '1');
      resolve(yes);
    } }));
  }).finally(() => { waiting = null; });
  return waiting;
};
