import { startIntro } from './intro';

// Что отличается, когда сайт открыт внутри приложения iOS/Android. В браузере всё это молчит.
const plugins = () => window.Capacitor?.Plugins || {};
export const isNative = () => Boolean(window.Capacitor?.isNativePlatform?.());

/** Адрес сайта для ссылок, которые человек отправит другому: внутри приложения location — capacitor://localhost. */
export const publicOrigin = () => import.meta.env.VITE_PUBLIC_URL || window.location.origin;

/** Окно браузера поверх приложения (Safari на iPhone, Chrome на Android) — для входа, который в самом приложении не открывается. onClosed — человек закрыл окно сам. */
export const openBrowser = async (url, onClosed) => {
  const { Browser } = plugins();
  const handle = onClosed && await Browser.addListener('browserFinished', () => { handle.remove(); onClosed(); });
  await Browser.open({ url, presentationStyle: 'popover' });
};
export const closeBrowser = () => { if (isNative()) plugins().Browser?.close()?.catch(() => {}); };

/** iPhone: смахнуть от края — «назад». Выключается, пока на экране меню, которое открывают тем же свайпом. */
export const backSwipe = (on) => { if (isNative()) plugins().AppLook?.setBackSwipe?.({ on })?.catch(() => {}); };

/** Иконка приложения: светлая у клиента, тёмная у юриста. Без await: iOS показывает своё окно. */
export const setAppIcon = (role) => { if (isNative()) plugins().AppLook?.setIcon({ look: role === 'lawyer' ? 'dark' : 'light' })?.catch(() => {}); };

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = reject;
  r.readAsDataURL(blob);
});

/** Файл, который сайт отдал бы через <a download>, приложение сохраняет и показывает «Поделиться». */
export const shareFile = async (href, name) => {
  const { Filesystem, Share } = plugins();
  const data = await toBase64(await (await fetch(href)).blob());
  const { uri } = await Filesystem.writeFile({ path: name.replace(/[\\/:*?"<>|]/g, '_'), data, directory: 'CACHE' });
  await Share.share({ title: name, url: uri });
};

/** Закрыть то, что открыто поверх экрана: меню, лист, окно. false — закрывать нечего. */
export const closeTop = () => {
  const over = [...document.querySelectorAll('.MuiModal-root:not(.MuiModal-hidden), [role="dialog"]:not([aria-hidden="true"])')].pop();
  if (over) (over.contains(document.activeElement) ? document.activeElement : over).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  return Boolean(over);
};

/** Один раз при запуске: строка состояния под цвет экрана, скачивание файлов, ссылки emaslaxat://. */
export const startNative = () => {
  const root = document.getElementById('root');
  const drawn = () => Boolean(root?.innerText?.trim());
  const unveil = (fadeOutDuration) => plugins().SplashScreen?.hide({ fadeOutDuration }).catch(() => {});
  let paintBars = () => {}; // Android, убирая заставку, возвращает значкам строки состояния белый цвет
  const intro = startIntro(drawn, () => unveil(0)?.then(() => paintBars()));
  if (!isNative()) return;
  const html = document.documentElement;
  html.classList.add('in-app');
  const paint = () => {
    const color = getComputedStyle(html).getPropertyValue('--canvas').trim();
    const dark = html.dataset.theme === 'dark';
    plugins().StatusBar?.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
    if (!/^#[0-9a-f]{6}$/i.test(color)) return;
    plugins().StatusBar?.setBackgroundColor({ color }).catch(() => {});
    plugins().AppLook?.setBars({ color, dark })?.catch(() => {}); // Android: окно и нижняя полоса; iPhone: клавиатура и системные окна в тон
  };
  new MutationObserver(paint).observe(html, { attributes: true, attributeFilter: ['data-theme', 'data-role'] });
  paint();
  paintBars = () => setTimeout(paint, 300);
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function nativeClick() {
    if (this.download && /^(blob|data):/.test(this.href)) shareFile(this.href, this.download).catch(() => {}); // закрыл «Поделиться» — тоже сюда
    else click.call(this);
  };
  if (!intro && root) { // без живой заставки (меньше движения, перезагрузка): системная стоит, пока не нарисован первый экран
    const ready = new MutationObserver(() => { if (drawn()) { ready.disconnect(); unveil(250); } });
    ready.observe(root, { childList: true, subtree: true });
  }
  // «Назад» на Android сначала закрывает то, что открыто поверх: меню, лист, окно. С первого экрана сворачивает приложение
  plugins().App?.addListener('backButton', ({ canGoBack }) => {
    if (closeTop()) return;
    if (canGoBack) window.history.back();
    else plugins().App.minimizeApp().catch(() => {});
  });
  plugins().App?.addListener('appUrlOpen', ({ url }) => {
    const path = `/${url.replace(/^[a-z]+:\/\//i, '').replace(/^\/+/, '')}`;
    if (/^emaslaxat:\/\//i.test(url)) window.location.assign(path);
  });
};
