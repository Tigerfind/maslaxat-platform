import { stripMarkdown } from './aiFormat';
import { caseTitleFrom, looksLikeDispute } from './aiFormat';

test('stripMarkdown сохраняет текст и удаляет разметку', () => {
  expect(stripMarkdown('## **Договор**: [источник](https://lex.uz)')).toBe('Договор: источник');
});

test('досье предлагается для спора, а не для общего вопроса', () => {
  expect(looksLikeDispute(['Какой срок исковой давности?'])).toBe(false);
  expect(looksLikeDispute(['Меня уволили 12 декабря и не платят зарплату 3 000 000 сум'])).toBe(true);
  expect(looksLikeDispute(['Посмотрите файл\n\n📎 Прикреплено: договор.pdf'])).toBe(true);
  expect(caseTitleFrom('Уволили без приказа. Что делать?')).toBe('Уволили без приказа');
  expect(caseTitleFrom('а'.repeat(90)).length).toBe(58);
});
