import { settle } from './SwipeRow';

test('строка: дотянули или взмахнули — срабатывает, приоткрыли — ждёт, передумали — возвращается', () => {
  expect(settle(-210, 0, 400)).toBe('full');
  expect(settle(-60, -1.2, 400)).toBe('full');
  expect(settle(-100, 0, 400)).toBe('open');
  expect(settle(-100, 0.8, 400)).toBe('shut');
  expect(settle(-20, -1.2, 400)).toBe('shut');
});
