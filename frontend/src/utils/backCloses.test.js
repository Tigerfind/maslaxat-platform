import { startBackCloses } from './backCloses';

const tick = () => new Promise((r) => setTimeout(r, 0));
const popped = () => new Promise((r) => window.addEventListener('popstate', () => setTimeout(r, 0), { once: true }));
const settle = () => new Promise((r) => setTimeout(r, 30)); // второй back() после пропуска заглушки
const modal = () => {
  const m = document.createElement('div');
  m.className = 'MuiModal-root';
  m.addEventListener('keydown', (e) => { if (e.key === 'Escape') m.remove(); });
  document.body.append(m);
  return m;
};

startBackCloses();

test('«назад» при открытом окне закрывает окно и оставляет человека на странице', async () => {
  window.history.pushState({}, '', '/lawyers/1');
  const m = modal();
  await tick();
  expect(window.history.state?.sheet).toBe(true); // заглушка легла в историю
  window.history.back();
  await popped();
  expect(document.body.contains(m)).toBe(false);
  expect(window.location.pathname).toBe('/lawyers/1');
});

test('окно закрыли крестиком: следующее «назад» сразу уводит на прошлую страницу', async () => {
  window.history.pushState({}, '', '/a');
  window.history.pushState({}, '', '/b');
  const m = modal();
  await tick();
  m.remove();
  await tick();
  window.history.back();
  await popped(); await settle();
  expect(window.location.pathname).toBe('/a');
});

test('меню закрыли переходом в раздел: «назад» возвращает на страницу, где открывали меню', async () => {
  window.history.pushState({}, '', '/c');
  const m = modal();
  await tick();
  m.remove(); // пункт меню: окно закрылось и сразу переход
  window.history.pushState({}, '', '/d');
  await tick();
  window.history.back();
  await popped(); await settle();
  expect(window.location.pathname).toBe('/c');
  expect(window.history.state?.sheet).toBeFalsy();
});
