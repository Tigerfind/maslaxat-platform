import { dialHour, dialPoint, workedOf } from './DayConsole';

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

test('итоги: сегодня и с понедельника, прошлая неделя не входит', () => {
  const now = new Date(2026, 11, 17, 15).getTime(); // четверг
  const at = (d, h = 10) => new Date(2026, 11, d, h).toISOString();
  expect(workedOf([{ entries: [{ startedAt: at(17), minutes: 30 }, { startedAt: at(14, 0), minutes: 60 }] }, { entries: [{ startedAt: at(13, 23), minutes: 500 }] }], now)).toEqual({ today: 30, week: 90 });
});
