import { vi } from 'vitest';
import { buzz, startHaptics } from './haptics';

test('вибрирует нажатие пальцем, а мышь и пустое место — нет', async () => {
  navigator.vibrate = vi.fn();
  startHaptics();
  document.body.innerHTML = '<button id="b">да</button><p id="p">текст</p>';
  const press = (id, pointerType) => {
    const el = document.getElementById(id);
    el.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerType }));
    el.click();
  };
  press('b', 'mouse'); press('p', 'touch');
  expect(navigator.vibrate).not.toHaveBeenCalled();
  press('b', 'touch');
  expect(navigator.vibrate).toHaveBeenCalledTimes(1);
  buzz(); // тот же миг — второго отклика нет
  expect(navigator.vibrate).toHaveBeenCalledTimes(1);
});
