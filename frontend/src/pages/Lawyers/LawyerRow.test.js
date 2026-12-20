import { spread } from './LawyerRow';

test('из дня берём первое, последнее и равномерно между ними; мало времени — показываем всё', () => {
  expect(spread([9, 10, 11, 12, 13, 14, 15])).toEqual([9, 11, 13, 15]);
  expect(spread([9, 10])).toEqual([9, 10]);
});
