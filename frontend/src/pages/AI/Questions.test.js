import { answersOf, answersText } from './Questions';

test('ответы уходят одним сообщением по строке на вопрос и читаются обратно', () => {
  const questions = [{ question: 'Кто вы?', options: ['Частное лицо'] }, { question: 'Сумма?', options: [] }, { question: 'Дата?', options: [] }];
  const text = answersText(questions, { 0: 'Частное лицо', 2: ' 1 ноября ' });
  expect(text).toBe('Кто вы? — Частное лицо\nДата? — 1 ноября');
  expect(answersOf(text)).toEqual(['Частное лицо', '1 ноября']);
  expect(answersText(questions, {})).toBe('');
});
