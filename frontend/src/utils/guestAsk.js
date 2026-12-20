// Разбор ИИ без входа. Вопрос и ответ ждут на этом устройстве сутки — столько же сервер хранит их по ключу claim.
const KEY = 'guestAsk';
const DAY = 24 * 3600000;

export const saveGuest = (entry) => { try { localStorage.setItem(KEY, JSON.stringify({ ...entry, at: Date.now() })); } catch { /* память браузера закрыта: ответ останется на экране */ } };
export const forgetGuest = () => localStorage.removeItem(KEY);
export const pendingGuest = () => {
  try {
    const entry = JSON.parse(localStorage.getItem(KEY));
    if (entry && !(Date.now() - entry.at < DAY)) forgetGuest(); // чужой вопрос не лежит на общем компьютере дольше суток
    return entry?.claim && entry.question && Date.now() - entry.at < DAY ? entry : null;
  } catch { return null; }
};
