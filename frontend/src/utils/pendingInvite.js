// Человек открыл приглашение юриста до входа: после входа или регистрации возвращаем его к нему.
// localStorage, а не вкладка: письмо с подтверждением почты открывается в новой
const KEY = 'invite-token';
export const keepInvite = (token) => localStorage.setItem(KEY, token);
export const dropInvite = () => localStorage.removeItem(KEY);
export const pendingInvite = () => { const token = localStorage.getItem(KEY); return token ? `/invite/${encodeURIComponent(token)}` : null; };
