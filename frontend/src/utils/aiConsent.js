import { isNative } from './native';

/*
  Согласие на обработку вопросов и файлов ИИ (App Store 5.1.2(i)). Ответ и дата лежат на сервере (users.aiConsent):
  true — согласен, false — отказался, null — ещё не спрашивали. Спрашиваем при регистрации и один раз при входе (<AiConsentGate />).
*/
export const AI_CONSENT_VERSION = '2026-12-22'; // сменились получатели или состав данных — новая версия здесь и в routes/users.js

// Запросы, которые несут к ИИ текст, переписку, описание дела или файлы человека
export const AI_REQUEST = /\/(ai\/chat\/message|ai\/guest|ai-chat\/message|ai-chat\/conversations\/[^/]+\/compact|analyze|board\/ask|words|ai-check|ai-analysis|profile\/linkedin-pdf)$|^\/?drafts\/?$/;

// Галочка на регистрации ставится раньше, чем появляется аккаунт: ждёт его в этой вкладке
const TICK = 'ai-consent-tick';
export const tickedAiConsent = () => sessionStorage.getItem(TICK) === '1';
export const tickAiConsent = (on) => (on ? sessionStorage.setItem(TICK, '1') : sessionStorage.removeItem(TICK));

export const saveAiConsent = async (api, agree) => (await api.put('/users/ai-consent', { agree, version: AI_CONSENT_VERSION })).data;

/** Последний сторож перед отправкой: можно ли слать этот запрос ИИ. Не узнали ответ — не шлём. */
export const mayAskAi = async (api) => {
  if (!localStorage.getItem('token')) return !isNative(); // гость на главной предупреждён строкой у поля; в приложении гостя нет
  const user = JSON.parse(localStorage.getItem('user') || 'null');
  if (user?.aiConsent) return true;
  try {
    const { aiConsent } = (await api.get('/auth/me')).data.user; // могли включить на другом устройстве
    return aiConsent === undefined || aiConsent === true; // undefined — сервер ещё без этого поля
  } catch { return false; }
};
