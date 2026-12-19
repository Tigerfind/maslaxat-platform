const { visibleDraft } = require('../src/services/studio');

test('черновик ответа: размышления, оборванный тег и служебные строки на экран не идут', () => {
  expect(visibleDraft('<think>считаю сроки')).toBe('');
  expect(visibleDraft('<think>считаю</think>\nНет, это незаконно.')).toBe('Нет, это незаконно.');
  expect(visibleDraft('Нет, это незаконно.\n<thi')).toBe('Нет, это незаконно.\n');
  expect(visibleDraft('Нет.\n\n**Что делать:**\n1. Иск.\n\nУточните: когда уволили? | Вчера')).toBe('Нет.\n\n**Что делать:**\n1. Иск.\n');
  expect(visibleDraft('Нет.\n[КАТЕГОРИЯ: Трудовое')).toBe('Нет.\n');
});
