import { toLatin, latinize } from './uzLatin';

test('кириллица переходит в латиницу по правилам узбекского', () => {
  expect(toLatin('Ўзбекистон қонунлари')).toBe('Oʻzbekiston qonunlari');
  expect(toLatin('Шартнома, ҳужжат, ғолиб')).toBe('Shartnoma, hujjat, gʻolib');
  expect(toLatin('Ер ва поезд')).toBe('Yer va poyezd');
  expect(toLatin('ЮРИСТ Чора')).toBe('YURIST Chora');
  expect(toLatin('Zoom’ни улаш {{name}} 3 кун')).toBe('Zoom’ni ulash {{name}} 3 kun');
});

test('списки и объекты переводятся целиком и не пересоздаются', () => {
  const steps = [{ title: 'Савол', desc: 'Жавоб' }, ['Иш', '/lawyer/ai']];
  expect(latinize(steps)).toEqual([{ title: 'Savol', desc: 'Javob' }, ['Ish', '/lawyer/ai']]);
  expect(latinize(steps)).toBe(latinize(steps));
});
