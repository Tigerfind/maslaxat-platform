import p from '../components/Brand/logoPaths';
import { buzz } from './haptics';
import './intro.css';

/**
 * Живая заставка приложения. Неподвижный знак системы подменяется таким же, две реплики расплетаются, бронзовая делает
 * полный оборот и вплетается обратно (то же движение, что у знака при ответе ИИ), и через окно в середине знака человек
 * влетает на готовый экран. Нажал — не ждём. Один раз за запуск и только в приложении: на сайте в браузере её нет.
 */
const WAIT = 2500, TURN = 1000, FLY = 640, LIMIT = 10000;
const HOLE = 'M-50 -20.7L-20.7 -50H20.7L50 -20.7V20.7L20.7 50H-20.7L-50 20.7Z'; // восьмиугольник внутри обеих линий знака
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const part = (x, from, to) => Math.min(1, Math.max(0, (x - from) / (to - from)));

const wanted = () => {
  const inApp = window.Capacitor?.isNativePlatform?.() || navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches;
  if (!inApp || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || sessionStorage.getItem('intro')) return false;
  sessionStorage.setItem('intro', '1'); // обновление страницы внутри приложения — не новый запуск
  return true;
};

/** ready() — нарисован ли первый экран, unveil() — убрать системную заставку, когда такой же знак уже на месте. Вернёт промис или null. */
export const startIntro = (ready, unveil) => {
  if (!wanted()) return null;
  const platform = window.Capacitor?.getPlatform?.();
  const box = document.createElement('div');
  box.className = 'intro'; box.setAttribute('aria-hidden', 'true');
  box.toggleAttribute('data-dark', platform === 'android' && localStorage.getItem('role') === 'lawyer'); // у Android заставка юриста тёмная, у iPhone одна на всех
  box.innerHTML = `<svg width="100%" height="100%" fill="none">
    <mask id="introG" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><path fill="#fff" d="M0 0H256V256H0Z"/><path class="cut" d="${p.cutG}" stroke="#000"/></mask>
    <mask id="introB" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256"><path fill="#fff" d="M0 0H256V256H0Z"/><path class="cut" d="${p.cutB}" stroke="#000"/></mask>
    <g class="all"><path class="paper" fill-rule="evenodd" d="M-3000 -3000H3000V3000H-3000Z${HOLE}"/><path class="paper plug" d="${HOLE}"/>
      <g transform="translate(-128 -128)" stroke-width="16" stroke-miterlimit="4">
        <g mask="url(#introG)"><path class="ours" d="${p.shape}"/></g><g mask="url(#introB)"><path class="theirs" d="${p.shape}"/></g>
      </g></g></svg><p><b>eMaslaXat</b>by AXELION</p>`;
  document.body.append(box);
  const one = (s) => box.querySelector(s), cuts = box.querySelectorAll('.cut');
  const all = one('.all'), plug = one('.plug'), ours = one('.ours'), theirs = one('.theirs'), words = one('p');
  const unit = (platform === 'android' ? 288 : 280) / 256 * 0.75; // размер знака в заставках: app-shell/icons/make.sh
  let middle = window.innerHeight / 2, hurry = false;
  box.addEventListener('pointerdown', () => { hurry = true; });

  const draw = (turn, fly) => {
    const e = ease(turn), k = ease(fly);
    const far = (Math.hypot(window.innerWidth, window.innerHeight) * 0.6) / (46 * unit); // во столько раз вырастет окно знака
    all.setAttribute('transform', `translate(${window.innerWidth / 2} ${middle + 2.3 * unit}) scale(${unit * far ** k})`);
    const gap = 26 * Math.max(1 - part(turn, 0, 0.14), part(turn, 0.84, 1)); // линии сходятся на ходу и снова переплетаются в конце
    cuts.forEach((c) => c.setAttribute('stroke-width', gap));
    ours.setAttribute('transform', `rotate(${-360 * e} 128 128)`);
    theirs.setAttribute('transform', `rotate(${135 + 360 * e} 128 128)`);
    plug.style.opacity = 1 - part(fly, 0, 0.3);
  };
  const run = () => {
    let last = 0, spent = 0, turns = 0, turn = 0, fly = 0, even = 0;
    const step = (now) => {
      even = last && now - last < 40 ? even + 1 : 0; // сколько кадров подряд идут ровно
      const dt = last ? Math.min(34, now - last) : 0; // страница грузится рывками: оборот задержится, но не перескочит
      last = now; spent += dt;
      // пока страница собирается, знак стоит: оборот на ходу загрузки замирал бы
      if (!turn && !turns && !fly && spent < WAIT && !(ready() && even > 4)) { requestAnimationFrame(step); return; }
      if (fly || (turn >= 1 && (ready() || spent > LIMIT)) || (hurry && ready())) {
        fly = Math.min(1, fly + dt / FLY);
      } else {
        if (turn >= 1) turn = 0; // экран ещё не готов — новый оборот
        turn = Math.min(1, turn + dt / TURN);
        if (turn === 1 && turns++ === 0) buzz(); // знак сплёлся
      }
      words.style.opacity = (turns ? 1 : part(turn, 0.3, 0.7)) * (1 - part(fly, 0, 0.35));
      words.style.transform = `translateY(${turns ? 0 : 10 * (1 - ease(part(turn, 0.3, 0.8)))}px)`;
      draw(turn, fly);
      if (fly < 1) requestAnimationFrame(step); else box.remove();
    };
    requestAnimationFrame(step);
  };
  const place = () => { draw(0, 0); words.style.top = `${middle + 92 * unit}px`; };
  box.style.visibility = 'hidden'; // до точного места не показываем: знак двоился бы с системным
  // Где система держит свой знак: iPhone считает середину от верха страницы, Android — от верха экрана
  const spot = platform === 'ios' ? Promise.resolve(window.screen.height / 2)
    : platform === 'android' ? Promise.resolve(window.Capacitor.Plugins?.StatusBar?.getInfo?.()).then((s) => window.screen.height / 2 - (s?.height || 0))
      : Promise.resolve(middle);
  return spot.catch(() => middle).then((y) => { middle = y; place(); box.style.visibility = ''; return new Promise((shown) => { requestAnimationFrame(() => requestAnimationFrame(shown)); }); }).then(() => unveil?.()).then(run); // два кадра: знак точно нарисован
};
