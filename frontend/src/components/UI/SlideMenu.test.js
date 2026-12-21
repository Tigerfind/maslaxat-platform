import React, { useState } from 'react';
import { vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import SlideMenu, { opens } from './SlideMenu';

vi.mock('../../i18n', () => ({ useTranslation: () => ({ t: (k) => k }) }));

test('отпустили палец: взмах решает сам, без взмаха — треть пути', () => {
  expect(opens(60, 0.8, 320)).toBe(true);
  expect(opens(300, -0.8, 320)).toBe(false);
  expect(opens(120, 0.1, 320, false)).toBe(true);
  expect(opens(80, 0, 320, false)).toBe(false);
  expect(opens(200, 0, 320, true)).toBe(false);
});

const Page = () => {
  const [open, setOpen] = useState(false);
  return <><p>страница</p><i>{open ? 'открыто' : 'закрыто'}</i><SlideMenu open={open} onOpen={() => setOpen(true)} onClose={() => setOpen(false)}><a href="#x">раздел</a></SlideMenu></>;
};
const drag = (el, from, to, dy = 0) => {
  fireEvent.touchStart(el, { touches: [{ clientX: from, clientY: 100 }] });
  for (let i = 1; i <= 4; i += 1) fireEvent.touchMove(el, { cancelable: true, touches: [{ clientX: from + ((to - from) * i) / 4, clientY: 100 + (dy * i) / 4 }] });
  fireEvent.touchEnd(el, { touches: [] });
};

test('страницу тянут вправо — меню открыто, по краю нажали — закрыто; прокрутка и движение влево не мешают', () => {
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320);
  const root = document.body.appendChild(Object.assign(document.createElement('div'), { id: 'root' }));
  render(<Page />, { container: root });
  const page = screen.getByText('страница');
  drag(page, 200, 20); expect(screen.getByText('закрыто')).toBeTruthy();
  drag(page, 100, 160, 300); expect(screen.getByText('закрыто')).toBeTruthy();
  drag(page, 20, 330); expect(screen.getByText('открыто')).toBeTruthy();
  expect(root.hasAttribute('inert')).toBe(true);
  act(() => { document.querySelector('.slide-back').click(); });
  expect(screen.getByText('закрыто')).toBeTruthy();
  expect(root.hasAttribute('inert')).toBe(false);
});

test('в приложении iPhone на экране с меню свайп от края не уводит «назад», без меню — снова «назад»', () => {
  const setBackSwipe = vi.fn(async () => {});
  window.Capacitor = { isNativePlatform: () => true, Plugins: { AppLook: { setBackSwipe } } };
  const { unmount } = render(<SlideMenu open={false} onOpen={() => {}} onClose={() => {}}>меню</SlideMenu>);
  expect(setBackSwipe).toHaveBeenLastCalledWith({ on: false });
  unmount();
  expect(setBackSwipe).toHaveBeenLastCalledWith({ on: true });
  delete window.Capacitor;
});
