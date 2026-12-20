import { afterEach, expect, it } from 'vitest';
import './uzDates';

afterEach(() => { document.documentElement.lang = ''; });
const day = new Date(2026, 11, 22, 15, 22);

it('узбекская дата латиницей: месяц словом, «завтра» по-узбекски', () => {
  document.documentElement.lang = 'uz-Latn';
  expect(day.toLocaleDateString('uz-UZ', { day: 'numeric', month: 'long' })).toMatch(/22.*dekabr/i);
  expect(new Intl.DateTimeFormat('uz', { month: 'long' }).format(day)).toMatch(/dekabr/i);
  expect(new Intl.RelativeTimeFormat('uz-Latn', { numeric: 'auto' }).format(1, 'day')).toBe('ertaga');
});

it('кириллица и другие языки не меняются; Intl.DateTimeFormat() без new работает', () => {
  document.documentElement.lang = 'uz';
  expect(day.toLocaleDateString('uz-UZ', { day: 'numeric', month: 'long' })).toMatch(/декабр/);
  document.documentElement.lang = 'uz-Latn';
  expect(day.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })).toBe('22 декабря');
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBeTruthy();
});

it('суммы: язык берётся из приложения, узбекские разряды через пробел', () => {
  const sum = (l) => (1800000).toLocaleString(l).replace(/\s/g, ' ');
  document.documentElement.lang = 'ru';
  expect(sum()).toBe('1 800 000');
  document.documentElement.lang = 'uz-Latn';
  expect(sum()).toBe('1 800 000');
  expect(sum('uz-UZ')).toBe('1 800 000');
  document.documentElement.lang = 'en';
  expect(sum()).toBe('1,800,000');
});
