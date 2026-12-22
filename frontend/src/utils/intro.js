import p from '../components/Brand/logoPaths';
import { buzz } from './haptics';
import './intro.css';

/**
 * Живая заставка приложения. Неподвижный знак системы подменяется таким же в той же точке, линии сходятся, делают оборот
 * навстречу друг другу и снова сплетаются; когда первый экран готов, заставка мягко растворяется. Нажал — не ждём.
 * Один раз за запуск и только в приложении: на сайте в браузере её нет.
 *
 * Двигаются только transform и opacity готовых слоёв (element.animate): их ведёт композитор, поэтому оборот не дёргается,
 * пока главный поток собирает и запускает код страницы. Прежняя версия на каждом кадре меняла атрибуты SVG с масками —
 * это перерисовка в главном потоке, и она теряла до трети кадров ровно в те секунды, когда грузится страница.
 */
const TURN = 1100, OUT = 420, LIMIT = 10000;
const SPIN = 'cubic-bezier(.65,0,.35,1)';
// Старый WebView без element.animate: заставка просто уходит, без оборота
const anim = (el, frames, opts) => (el.animate ? el.animate(frames, opts) : { finished: Promise.resolve() });

const wanted = () => {
  const inApp = window.Capacitor?.isNativePlatform?.() || navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches;
  if (!inApp || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || sessionStorage.getItem('intro')) return false;
  sessionStorage.setItem('intro', '1'); // обновление страницы внутри приложения — не новый запуск
  return true;
};

/** Знак 256×256, как в заставке системы. cut — какая линия разрезана в местах переплетения, без cut — сплошная. */
const mark = (cls, cut) => `<svg class="${cls}" viewBox="0 0 256 256" fill="none" stroke-width="16" stroke-miterlimit="4">${cut ? `
  <mask id="${cls}G" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><path fill="#fff" d="M0 0H256V256H0Z"/><path d="${p.cutG}" stroke="#000" stroke-width="26"/></mask>
  <mask id="${cls}B" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><path fill="#fff" d="M0 0H256V256H0Z"/><path d="${p.cutB}" stroke="#000" stroke-width="26"/></mask>
  <g mask="url(#${cls}G)"><path class="ours" d="${p.shape}"/></g><g mask="url(#${cls}B)"><path class="theirs" d="${p.shape}" transform="rotate(135 128 128)"/></g>`
  : `<path class="${cut === false ? 'ours' : 'theirs'}" d="${p.shape}"${cut === false ? '' : ' transform="rotate(135 128 128)"'}/>`}</svg>`;

/**
 * Где центр системного знака в координатах страницы.
 * iPhone: LaunchScreen.storyboard ставит знак в середину безопасной зоны; точку в координатах страницы отдаёт приложение
 * (AppLook.splashMiddle), потому что env(safe-area-inset-*) в нашем WebView нули. Раньше знак считался от середины экрана,
 * а страница начинается ниже строки состояния (StatusBar.overlaysWebView = false) — 54 pt на iPhone 17 Pro: это был прыжок вниз.
 * Android: системная заставка ставит знак в середину экрана, страница начинается под строкой состояния.
 */
export const systemMiddle = (platform, { screenHeight, pageHeight, statusBar = 0, native }) => {
  if (platform === 'ios') return native ?? screenHeight / 2 - Math.max(0, screenHeight - pageHeight);
  if (platform === 'android') return screenHeight / 2 - statusBar;
  return pageHeight / 2;
};

/** ready() — нарисован ли первый экран, unveil() — убрать системную заставку, когда такой же знак уже на месте. Вернёт промис или null. */
export const startIntro = (ready, unveil) => {
  if (!wanted()) return null;
  const platform = window.Capacitor?.getPlatform?.();
  const box = document.createElement('div');
  box.className = 'intro'; box.setAttribute('aria-hidden', 'true');
  box.toggleAttribute('data-dark', platform === 'android' && localStorage.getItem('role') === 'lawyer'); // у Android заставка юриста тёмная, у iPhone одна на всех
  box.innerHTML = `<div class="mark">${mark('woven', true)}${mark('ours-alone', false)}${mark('theirs-alone')}</div><p><b>eMaslaXat</b>by AXELION</p>`;
  document.body.append(box);
  const one = (s) => box.querySelector(s);
  const sign = one('.mark'), woven = one('.woven'), ours = one('.ours-alone'), theirs = one('.theirs-alone'), words = one('p');
  const unit = (platform === 'android' ? 288 : 280) / 256 * 0.75; // размер знака в заставках: app-shell/icons/make.sh
  let hurry = false;
  box.addEventListener('pointerdown', () => { hurry = true; });

  const place = (middle) => {
    const size = 256 * unit, y = middle + 3 * unit; // make.sh сдвигает знак в заставке на 3 единицы вниз
    Object.assign(sign.style, { width: `${size}px`, height: `${size}px`, left: `calc(50% - ${size / 2}px)`, top: `${y - size / 2}px` });
    words.style.top = `${middle + 92 * unit}px`;
  };

  // Один оборот: сплетённый знак растворяется в две сплошные линии, они проходят круг навстречу друг другу и сплетаются снова
  const turn = (first) => {
    const fade = [{ opacity: 1 }, { opacity: 0, offset: 0.12 }, { opacity: 0, offset: 0.88 }, { opacity: 1 }];
    const solo = [{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }];
    const run = { duration: TURN, fill: 'both' };
    anim(woven, fade, run);
    anim(ours, solo, run); anim(theirs, solo, run);
    anim(ours, [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-360deg)' }], { ...run, easing: SPIN });
    if (first) anim(words, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 500, delay: 300, easing: 'ease-out', fill: 'both' });
    return anim(theirs, [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { ...run, easing: SPIN }).finished;
  };
  const leave = () => {
    anim(sign, [{ transform: 'none' }, { transform: 'scale(1.12)' }], { duration: OUT, easing: 'ease-in', fill: 'both' });
    return anim(box, [{ opacity: 1 }, { opacity: 0 }], { duration: OUT, easing: 'ease-in', fill: 'both' }).finished;
  };
  const play = async () => {
    const start = performance.now();
    for (let n = 0; ; n += 1) {
      await turn(n === 0);
      if (n === 0) buzz(); // знак сплёлся
      if (ready() || hurry || performance.now() - start > LIMIT) break; // экран не готов — ещё оборот
    }
    await leave();
    box.remove();
  };

  box.style.visibility = 'hidden'; // до точного места не показываем: знак двоился бы с системным
  const plugins = window.Capacitor?.Plugins || {};
  const asked = platform === 'android' ? plugins.StatusBar?.getInfo?.() : platform === 'ios' ? plugins.AppLook?.splashMiddle?.() : null;
  return Promise.resolve(asked).catch(() => null)
    .then((got) => {
      place(systemMiddle(platform, { screenHeight: window.screen.height, pageHeight: window.innerHeight, statusBar: got?.height || 0, native: got?.middle }));
      box.style.visibility = '';
    })
    .then(() => new Promise((shown) => { requestAnimationFrame(() => requestAnimationFrame(shown)); })) // два кадра: знак точно нарисован
    .then(() => unveil?.())
    .then(() => play().catch(() => box.remove()));
};
