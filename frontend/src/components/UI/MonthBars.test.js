import { niceMax } from './MonthBars';

test('niceMax rounds the scale up to 1, 2 or 5 times a power of ten', () => {
  expect([0, 3, 14, 180000, 500, 5100].map(niceMax)).toEqual([0, 5, 20, 200000, 500, 10000]);
});
