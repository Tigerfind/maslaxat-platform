import { lastStage, resultOf } from './aiStream';

test('обычный ответ сервера проходит как есть, этапов нет', () => {
  const body = { message: 'Ответ', conversationId: 'c1' };
  expect(resultOf(body)).toBe(body);
  expect(lastStage(JSON.stringify(body))).toBeNull();
});

test('поток: виден последний этап, оборванная строка не мешает, итог берётся из строки done', () => {
  const stream = '{"stage":"read"}\n{"stage":"search","found":4}\n{"sta';
  expect(lastStage(stream)).toEqual({ stage: 'search', found: 4 });
  expect(resultOf('{"stage":"write"}\n{"done":true,"status":200,"body":{"message":"Готово"}}\n')).toEqual({ message: 'Готово' });
});

test('ошибка в потоке похожа на отказ сервера, обрыв без итога — ошибка', () => {
  try { resultOf('{"done":true,"status":429,"body":{"error":"Лимит"}}'); throw new Error('нет ошибки'); } catch (e) {
    expect(e.response).toEqual({ status: 429, data: { error: 'Лимит' } });
  }
  expect(() => resultOf('{"stage":"write"}\n')).toThrow();
});

test('число найденных статей не теряется, когда следом в той же порции пришёл следующий этап', () => {
  const stream = [{ stage: 'read' }, { stage: 'search' }, { stage: 'search', found: 5 }, { stage: 'write' }].map((x) => JSON.stringify(x)).join('\n');
  expect(lastStage(stream)).toEqual({ stage: 'write', found: 5 });
});
