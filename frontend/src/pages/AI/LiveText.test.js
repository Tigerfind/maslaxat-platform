import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';
import LiveText from './LiveText';

test('ответ появляется по частям, нажатие показывает его целиком и сообщает о конце', () => {
  vi.useFakeTimers();
  const onDone = vi.fn();
  const text = 'Работодатель обязан выплатить зарплату не реже одного раза в полмесяца';
  render(<LiveText text={text} onDone={onDone} />);
  expect(screen.queryByText(text)).toBeNull();
  act(() => { vi.advanceTimersByTime(60); });
  expect(screen.queryByText(text)).toBeNull();
  expect(screen.getByText(/^Работодатель/)).toBeTruthy();
  fireEvent.click(screen.getByText(/^Работодатель/));
  expect(screen.getByText(text)).toBeTruthy();
  expect(onDone).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});
