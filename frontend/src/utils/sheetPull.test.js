import { vi } from 'vitest';
import { leaves, startSheetPull } from './sheetPull';

const touch = (el, type, y, at) => { const e = new Event(type, { bubbles: true, cancelable: true }); e.touches = type === 'touchend' ? [] : [{ clientX: 50, clientY: y }]; Object.defineProperty(e, 'timeStamp', { value: at }); el.dispatchEvent(e); };
const pull = (el, by) => { touch(el, 'touchstart', 100, 0); touch(el, 'touchmove', 100 + by / 2, 200); touch(el, 'touchmove', 100 + by, 900); touch(el, 'touchend', 0, 1200); };

test('взмах решает сам, без взмаха нужна треть, обратный взмах возвращает', () => {
  expect([leaves(20, 0.6, 400), leaves(140, 0, 400), leaves(60, 0, 400), leaves(300, -0.6, 400)]).toEqual([true, true, false, false]);
});

test('окно закрывает Escape, чуть потянутое остаётся, прокрученный список окно не тянет', () => {
  vi.useFakeTimers();
  window.innerWidth = 390;
  startSheetPull();
  document.body.innerHTML = '<div><div class="MuiDialog-paper"><div id="list">текст</div></div></div>';
  const paper = document.querySelector('.MuiDialog-paper'), list = document.getElementById('list'), esc = vi.fn();
  Object.defineProperty(paper, 'offsetHeight', { value: 420 });
  paper.parentNode.addEventListener('keydown', (e) => esc(e.key));
  pull(list, 60); vi.runAllTimers(); expect(esc).not.toHaveBeenCalled();
  list.scrollTop = 30; pull(list, 300); vi.runAllTimers(); expect(esc).not.toHaveBeenCalled();
  list.scrollTop = 0; pull(list, 300); vi.runAllTimers(); expect(esc).toHaveBeenCalledWith('Escape');
  expect(paper.style.transform).toBe(''); // не закрылось — вернулось на место
  vi.useRealTimers();
});
