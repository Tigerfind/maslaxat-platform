import { draftOf, lastStage, resultOf } from './aiStream';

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

it('копит черновик из порций и стирает его, когда модель начинает заново', () => {
  const s = '{"stage":"search","found":3}\n{"stage":"write","delta":"Нет. "}\n{"stage":"write","reset":true}\n{"stage":"write","delta":"Да, "}\n{"stage":"write","delta":"законно."}\n{"stage":"check"}\n';
  expect(draftOf(s)).toBe('Да, законно.');
  expect(draftOf('{"stage":"write"}\n')).toBe('');
  expect(lastStage(s).stage).toBe('check');
});

it('держит последний непустой список найденных статей', () => {
  const s = '{"stage":"search","found":1,"sources":[{"ref":"ст. 1"}]}\n{"stage":"search"}\n{"stage":"search","found":2,"sources":[{"ref":"ст. 2"},{"ref":"ст. 3","title":"Сроки"}]}\n{"stage":"write"}\n';
  expect(lastStage(s)).toEqual({ stage: 'write', found: 2, sources: [{ ref: 'ст. 2' }, { ref: 'ст. 3', title: 'Сроки' }] });
  expect(lastStage('{"stage":"search","found":1,"sources":[{"ref":"ст. 1"}]}\n{"stage":"search"}\n').sources).toEqual([{ ref: 'ст. 1' }]);
});

it('понятый вопрос держится, когда следом пришли другие этапы', () => {
  expect(lastStage('{"stage":"search","understood":"Муж не платит алименты"}\n{"stage":"write","delta":"Да"}\n').understood).toBe('Муж не платит алименты');
});
