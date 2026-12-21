import { dayStrips } from './DayStrip';

test('полоса дня: записи по дням Ташкента, звонок отдельным отрезком', () => {
  const entries = [
    { id: 'w', startedAt: '2026-12-21T08:00:00Z', minutes: 20 }, // 13:00 по Ташкенту
    { id: 'c', startedAt: '2026-12-21T09:05:00Z', minutes: 18, call: true },
    { id: 'n', startedAt: '2026-12-20T19:30:00Z', minutes: 30 }, // 00:30 уже 21-го
    { id: 'y', date: '2026-12-19T05:00:00Z', minutes: 60 },
    { id: 'p', date: '2026-12-19T09:00:00Z', minutes: 25, call: true, paidApart: true }, // оплачена отдельно
  ];
  const [today, yesterday] = dayStrips(entries);
  expect(today.day).toBe('2026-12-21');
  expect(today.spans.map((s) => [s.id, s.call])).toEqual([['n', false], ['w', false], ['c', true]]);
  expect(today.start).toBe(Date.parse('2026-12-20T19:00:00Z')); // шкала растянута до полуночной записи
  expect(today.spans[2].to - today.spans[2].from).toBe(18 * 60000);
  expect(yesterday.day).toBe('2026-12-19');
  expect(yesterday.end - yesterday.start).toBe(9 * 3600000); // 9–18
  expect(yesterday.spans.map((x) => [x.id, x.paid])).toEqual([['y', false], ['p', true]]);
});
