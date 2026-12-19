import { answerText, choicesOf } from './ClarifyForm';

test('варианты берутся только из «или» в самом вопросе', () => {
  expect(choicesOf('Срочный или бессрочный договор')).toEqual(['Срочный', 'Бессрочный договор']);
  expect(choicesOf('Устно, письменно или по почте')).toEqual(['Устно', 'Письменно', 'По почте']);
  expect(choicesOf('Muddatli yoki muddatsiz shartnoma')).toEqual(['Muddatli', 'Muddatsiz shartnoma']);
  expect(choicesOf('Дата увольнения')).toEqual([]);
  expect(choicesOf('Был ли подписан приказ об увольнении с указанием причины или вас просто перестали пускать на работу')).toEqual([]);
});

test('ответ собирается из заполненных пунктов', () => {
  expect(answerText(['Дата увольнения', 'Размер долга', 'Есть ли договор'], { 0: '12 мая', 2: ' да ' })).toBe('Дата увольнения: 12 мая\nЕсть ли договор: да');
  expect(answerText(['Дата'], {})).toBe('');
});
