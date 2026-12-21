import { artOf } from './chainArt';

const art = (title) => artOf({ kind: 'event', title });

test('иск и акт — только целым словом', () => {
  expect(art('Исковое заявление в суд')).toBe('lawsuit');
  expect(art('Подали иск')).toBe('lawsuit');
  expect(art('Срок исковой давности')).not.toBe('lawsuit');
  expect(art('Риск неоплаты')).not.toBe('lawsuit');
  expect(art('Акт сверки')).toBe('act');
  expect(art('Счёт-фактура')).not.toBe('act');
});
