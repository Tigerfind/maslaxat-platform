import { ICONS } from './Icon';

test('у каждого значка есть контур, а ромб лежит внутри сетки 24', () => {
  Object.entries(ICONS).forEach(([name, [path, acc]]) => {
    expect(path, name).toMatch(/^M[\d.]/);
    if (acc) acc.slice(0, 2).forEach((v) => { expect(v - acc[2], name).toBeGreaterThanOrEqual(2); expect(v + acc[2], name).toBeLessThanOrEqual(22); });
  });
});
