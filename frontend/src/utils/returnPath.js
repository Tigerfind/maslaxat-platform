const KEY = 'returnTo';

/** Вход потребовался посреди дела (истёк или открыли ссылку): запоминаем страницу, чтобы после входа вернуть на неё. */
export const rememberPath = (path = window.location.pathname + window.location.search) => {
  if (path.length > 1) sessionStorage.setItem(KEY, JSON.stringify({ path, at: Date.now() }));
};
export const returnPath = () => {
  try {
    const { path, at } = JSON.parse(sessionStorage.getItem(KEY)) || {};
    return Date.now() - at < 30 * 60000 && /^\/(?!\/)/.test(path) ? path : null;
  } catch { return null; }
};
export const forgetPath = () => sessionStorage.removeItem(KEY);
