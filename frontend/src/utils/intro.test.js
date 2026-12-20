import { vi } from 'vitest';
import { startIntro } from './intro';

const shown = () => document.querySelector('.intro');
beforeEach(() => { sessionStorage.clear(); shown()?.remove(); delete window.navigator.standalone; vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] }); });
afterEach(() => vi.useRealTimers());

test('на сайте в браузере заставки нет', () => { expect(startIntro(() => true)).toBe(null); expect(shown()).toBe(null); });

test('в приложении играет один раз за запуск и ждёт первый экран', async () => {
  window.navigator.standalone = true;
  let drawn = false;
  const ready = startIntro(() => drawn);
  expect(startIntro(() => true)).toBe(null); // перезагрузка страницы не повторяет
  await vi.advanceTimersByTimeAsync(50); await ready;
  await vi.advanceTimersByTimeAsync(4000); expect(shown()).not.toBe(null); // экрана нет — крутится дальше
  drawn = true;
  await vi.advanceTimersByTimeAsync(2500); expect(shown()).toBe(null);
});
