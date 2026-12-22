import React from 'react';
import { vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import Thinking from './Thinking';
import { CamelSeat } from './Camel';

const view = (props) => <LanguageProvider><Thinking stage="search" compact {...props} /></LanguageProvider>;
const has = (c, pose) => Boolean(c.querySelector(`.camel-${pose}:not(.camel-off)`));

test('пока elɘx думает — читает; пошёл ответ — уходит с листами и пропадает', () => {
  vi.useFakeTimers();
  const { container, rerender } = render(view({ camel: true, writing: false }));
  expect(has(container, 'read')).toBe(true);
  rerender(view({ camel: true, writing: true }));
  expect([has(container, 'read'), has(container, 'leave')]).toEqual([false, true]);
  act(() => vi.advanceTimersByTime(3100));
  expect(container.querySelector('.camel')).toBeNull();
  vi.useRealTimers();
});

test('второй вопрос подряд: снова читает и снова уходит', () => {
  const { container, rerender } = render(<CamelSeat show />);
  rerender(<CamelSeat show={false} />);
  rerender(<CamelSeat show />);
  expect(has(container, 'read')).toBe(true);
  rerender(<CamelSeat show={false} />);
  expect(has(container, 'leave')).toBe(true);
});

test('просьба без движения — просто исчезает; ответ пришёл сразу — его и не было', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { container, rerender } = render(<CamelSeat show />);
  rerender(<CamelSeat show={false} />);
  expect(container.firstChild).toBeNull();
  vi.unstubAllGlobals();
  expect(render(<CamelSeat show={false} />).container.firstChild).toBeNull();
});

test('в кабинете юриста и у документа его нет', () => {
  expect(render(view({ camel: false, writing: false })).container.querySelector('.camel')).toBeNull();
});
