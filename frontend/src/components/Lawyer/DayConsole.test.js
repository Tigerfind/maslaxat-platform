import { dayHour, dayLeft, dayOf, hourOf, workedOf } from './DayConsole';

// Точка метки и обратный расчёт часа должны сходиться, иначе метка «прыгает» при перетаскивании
test('час под пальцем совпадает с часом метки, за краями — край дня', () => {
  for (const hour of [8, 9.5, 12, 14, 17.5, 20]) expect(dayHour(parseFloat(dayLeft(hour)), 100)).toBe(hour);
  expect(dayHour(-20, 100)).toBe(8);
  expect(dayHour(140, 100)).toBe(20);
});

test('итоги: сегодня и с понедельника, прошлая неделя не входит', () => {
  const now = new Date(2026, 11, 17, 15).getTime(); // четверг
  const at = (d, h = 10) => new Date(2026, 11, d, h).toISOString();
  expect(workedOf([{ entries: [{ startedAt: at(17), minutes: 30 }, { startedAt: at(14, 0), minutes: 60 }] }, { entries: [{ startedAt: at(13, 23), minutes: 500 }] }], now)).toEqual({ today: 30, week: 90 });
});

test('день и час берутся в поясе юриста: в Нью-Йорке ташкентская встреча не уезжает', () => {
  const call = '2026-12-16T20:30:00Z'; // 01:30 17-го в Ташкенте
  expect([dayOf(call, 'Asia/Tashkent'), hourOf(call, 'Asia/Tashkent')]).toEqual(['2026-12-17', 1.5]);
  expect([dayOf(call, 'America/New_York'), hourOf(call, 'America/New_York')]).toEqual(['2026-12-16', 15.5]);
  const list = [{ entries: [{ startedAt: call, minutes: 20 }] }];
  expect(workedOf(list, Date.parse('2026-12-17T05:00:00Z'), 'Asia/Tashkent').today).toBe(20);
  expect(workedOf(list, Date.parse('2026-12-17T15:00:00Z'), 'America/New_York').today).toBe(0);
});
