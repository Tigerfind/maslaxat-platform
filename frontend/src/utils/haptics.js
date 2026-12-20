import { toast } from 'react-toastify';

/** Короткий отклик телефона: light — нажатие, medium — жест дошёл до точки, где сработает; success/error — чем кончилось. На компьютере молчит. */
const WEB = { light: 8, medium: 16, success: [10, 60, 14], error: [18, 60, 18, 60, 18] };
let last = 0;
export const buzz = (kind = 'light') => {
  const now = Date.now();
  if (kind === 'light' && now - last < 60) return; // жест и нажатие в один миг — один отклик
  last = now;
  const native = window.Capacitor?.isNativePlatform?.() && window.Capacitor.Plugins?.Haptics;
  if (!native) { navigator.vibrate?.(WEB[kind]); return; }
  const type = kind.toUpperCase();
  (kind === 'success' || kind === 'error' ? native.notification({ type }) : native.impact({ style: type })).catch(() => {});
};

const PRESS = 'button, a[href], summary, label:has(input), [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"]';
/** Один слушатель на всё приложение: отклик на каждое нажатие пальцем и на итог действия. */
export const startHaptics = () => {
  let finger = false;
  document.addEventListener('pointerdown', (e) => { finger = e.pointerType === 'touch'; }, { capture: true, passive: true });
  document.addEventListener('click', (e) => { if (finger && e.target.closest?.(PRESS)) buzz(); }, { capture: true, passive: true });
  toast.onChange?.(({ status, type }) => { if (finger && status === 'added' && (type === 'success' || type === 'error')) buzz(type); });
};
