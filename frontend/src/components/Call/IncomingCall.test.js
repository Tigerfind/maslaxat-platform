import { vi } from 'vitest';
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import IncomingCall from './IncomingCall';

vi.mock('../../i18n', () => ({ useTranslation: () => ({ t: (key) => key, language: 'ru' }) }));
beforeAll(() => {
  Element.prototype.setPointerCapture = () => {};
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 160 }); // нить 160px
  if (!window.PointerEvent) window.PointerEvent = class extends MouseEvent {};
});
const draw = () => {
  const on = { onAccept: vi.fn(), onDecline: vi.fn() };
  render(<IncomingCall call={{ callerName: 'Иванов Иван', callerRole: 'lawyer', type: 'video' }} {...on} />);
  const gem = document.querySelector('.call-line i');
  const pull = (by, last = 'pointerUp') => { fireEvent.pointerDown(gem, { clientX: 100 }); fireEvent.pointerMove(gem, { clientX: 100 + by }); fireEvent[last](gem, { clientX: 100 + by }); };
  return { ...on, pull };
};

test('кнопки отвечают на простое нажатие, видно, кто звонит', () => {
  const { onAccept, onDecline } = draw();
  expect(screen.getByRole('heading', { name: 'Иванов Иван' })).toBeTruthy();
  expect(document.querySelector('.call-sign text').textContent).toBe('ИИ');
  fireEvent.click(screen.getByText('call.accept')); fireEvent.click(screen.getByText('call.decline'));
  expect([onAccept.mock.calls.length, onDecline.mock.calls.length]).toEqual([1, 1]);
});

test('ромб: дотянул — ответ, не дотянул или палец увели системным жестом — ничего', () => {
  const { onAccept, onDecline, pull } = draw();
  pull(30); pull(80, 'pointerCancel');
  expect([onAccept.mock.calls.length, onDecline.mock.calls.length]).toEqual([0, 0]);
  pull(80); expect(onAccept).toHaveBeenCalledTimes(1);
  pull(-80); expect(onDecline).toHaveBeenCalledTimes(1);
});
