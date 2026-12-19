import { daysAway, nearDate } from './nearDate';

const now = new Date(2026, 11, 19, 12, 0);
test('рядом с сегодняшним днём пишет слово, дальше дату', () => {
  expect(nearDate(new Date(2026, 11, 20, 15, 0), 'ru', now)).toBe('Завтра, 15:00');
  expect(nearDate(new Date(2026, 11, 19, 9, 5), 'ru', now)).toBe('Сегодня, 09:05');
  expect(nearDate(new Date(2026, 11, 25, 10, 0), 'ru', now)).toBe('25 декабря, 10:00');
  expect(nearDate(new Date(2027, 0, 12, 10, 0), 'ru', now)).toMatch(/^12 января 2027/);
  expect(nearDate('нет', 'ru', now)).toBe('');
  expect(daysAway(new Date(2026, 11, 22, 1, 0), 'ru', now)).toBe('через 3 дня');
});
