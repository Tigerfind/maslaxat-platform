import { ART, artOf } from './chainArt';
import pdfArt from '../../../../backend/api/src/assets/chainArt.json';

const art = (title) => artOf({ kind: 'event', title });

test('иск и акт — только целым словом', () => {
  expect(art('Исковое заявление в суд')).toBe('lawsuit');
  expect(art('Подали иск')).toBe('lawsuit');
  expect(art('Срок исковой давности')).not.toBe('lawsuit');
  expect(art('Риск неоплаты')).not.toBe('lawsuit');
  expect(art('Акт сверки')).toBe('act');
  expect(art('Счёт-фактура')).not.toBe('act');
});

test('в PDF те же рисунки, что на экране', () => expect(pdfArt).toEqual(ART));
