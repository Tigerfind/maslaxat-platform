import { vi } from 'vitest';
import { startIntro, systemMiddle } from './intro';

const shown = () => document.querySelector('.intro');
beforeEach(() => { sessionStorage.clear(); shown()?.remove(); delete window.navigator.standalone; vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] }); });
afterEach(() => vi.useRealTimers());

test('на сайте в браузере заставки нет', () => { expect(startIntro(() => true)).toBe(null); expect(shown()).toBe(null); });

test('в приложении играет один раз за запуск и уходит, когда экран готов', async () => {
  window.navigator.standalone = true;
  const ready = startIntro(() => true);
  expect(startIntro(() => true)).toBe(null); // перезагрузка страницы не повторяет
  expect(shown()).not.toBe(null);
  await vi.advanceTimersByTimeAsync(50); await ready;
  await vi.advanceTimersByTimeAsync(50);
  expect(shown()).toBe(null);
});

test('знак встаёт в точку системной заставки, а не в середину страницы', () => {
  expect(systemMiddle('ios', { native: 397 })).toBe(397); // точка от приложения: середина безопасной зоны в координатах страницы
  // без точки от приложения — середина экрана минус строка состояния над страницей (iPhone 17 Pro: 874 и 820 pt)
  expect(systemMiddle('ios', { screenHeight: 874, pageHeight: 820 })).toBe(383);
  expect(systemMiddle('android', { screenHeight: 915, pageHeight: 891, statusBar: 24 })).toBe(433.5);
  expect(systemMiddle(undefined, { pageHeight: 800 })).toBe(400);
});
