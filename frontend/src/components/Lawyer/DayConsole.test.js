import { dialHour, dialPoint } from './DayConsole';

// Точка метки и обратный расчёт часа должны сходиться, иначе метка «прыгает» при перетаскивании
test('час под указателем совпадает с часом метки', () => {
  for (const hour of [8, 9.5, 12, 14, 17.5, 20]) {
    const p = dialPoint(hour);
    expect(dialHour(parseFloat(p.left) * 4 - 200, parseFloat(p.top) * 4 - 200)).toBe(hour);
  }
});

test('ниже разрыва дуги берётся ближайший край дня', () => {
  expect(dialHour(-20, 150)).toBe(8);
  expect(dialHour(20, 150)).toBe(20);
});
