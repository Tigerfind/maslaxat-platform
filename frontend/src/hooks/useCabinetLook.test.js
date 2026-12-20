import { renderHook } from '@testing-library/react';
import useCabinetLook from './useCabinetLook';

const el = document.documentElement;
beforeEach(() => { localStorage.clear(); el.setAttribute('data-theme', 'light'); el.setAttribute('data-role', 'client'); });

test('вошёл на странице — тема остаётся, просто ушёл — возвращается прежняя', () => {
  const left = renderHook(() => useCabinetLook(true)); left.unmount();
  expect(el.dataset.theme).toBe('light');
  const entered = renderHook(() => useCabinetLook(true)); localStorage.setItem('token', 't'); entered.unmount();
  expect(el.dataset.theme).toBe('dark');
});

test('уже вошедшему страница возвращает его тему', () => {
  localStorage.setItem('token', 't'); el.setAttribute('data-theme', 'dark'); el.setAttribute('data-role', 'lawyer');
  renderHook(() => useCabinetLook()).unmount();
  expect([el.dataset.theme, el.dataset.role]).toEqual(['dark', 'lawyer']);
});
