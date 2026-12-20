import { vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useVisibleArea } from './PhoneChrome';

const root = document.documentElement;
const keyboard = () => root.hasAttribute('data-keyboard');
let view;
const resize = (height, width = 390) => { Object.assign(view, { height, width }); view.dispatchEvent(new Event('resize')); };

beforeEach(() => {
  vi.useFakeTimers();
  view = Object.assign(new EventTarget(), { height: 844, width: 390, offsetTop: 0 });
  vi.stubGlobal('visualViewport', view);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test('клавиатура узнаётся и когда окно сжалось целиком; меню, открытое при ней, её не теряет', () => {
  vi.stubGlobal('innerHeight', 844);
  const page = renderHook(() => useVisibleArea(true));
  expect(keyboard()).toBe(false);
  vi.stubGlobal('innerHeight', 508); // приложение: innerHeight падает вместе с видимой областью
  resize(508);
  expect(keyboard()).toBe(true);
  const menu = renderHook(() => useVisibleArea(true));
  expect(keyboard()).toBe(true);
  menu.unmount();
  resize(844);
  expect(keyboard()).toBe(false);
  page.unmount();
});

test('ушли со страницы сразу после набора: отложенный пересчёт не возвращает высоту', () => {
  const page = renderHook(() => useVisibleArea(true));
  window.dispatchEvent(new Event('focusout'));
  page.unmount();
  vi.advanceTimersByTime(1000);
  expect(root.style.getPropertyValue('--ai-h')).toBe('');
  expect(keyboard()).toBe(false);
});
