import { growLog, stageTimes, lexUrl } from './Thinking';

test('время этапа — до начала следующего, последнего — до конца; перевод считается сверкой', () => {
  const log = [{ stage: 'read', t: 0 }, { stage: 'search', t: 2000 }, { stage: 'check', t: 9000 }, { stage: 'translate', t: 12000 }];
  expect(stageTimes(log, 15000)).toEqual([{ i: 0, sec: 2 }, { i: 1, sec: 7 }, { i: 3, sec: 6 }]);
});

test('этапов, о которых сервер не сообщал, в ходе работы нет', () => {
  expect(stageTimes([], 5000)).toEqual([]);
  expect(stageTimes([{ stage: 'unknown', t: 0 }], 5000)).toEqual([]);
});

it('ссылку статьи открывает только на lex.uz по https', () => {
  expect(lexUrl('https://lex.uz/docs/6257288')).toBe('https://lex.uz/docs/6257288');
  expect(lexUrl('https://www.lex.uz/ru/docs/1')).toBe('https://www.lex.uz/ru/docs/1');
  ['http://lex.uz/docs/1', 'https://lex.uz.evil.com/x', `java${'script'}:alert(1)`, 'https://evil.com/?https://lex.uz/', undefined].forEach((u) => expect(lexUrl(u)).toBeNull());
});

test('строки «что делаю» копятся по одной, имя получает и безымянный этап, повторная порция ничего не дублирует', () => {
  let log = growLog([], { stage: 'read' }, 0);
  const notes = [{ stage: 'read', note: 'Разбираю вопрос' }, { stage: 'search', note: 'Ищу нормы в ТК' }];
  log = growLog(log, { stage: 'search', notes }, 1000);
  log = growLog(log, { stage: 'search', notes }, 1500);
  log = growLog(log, { stage: 'search', notes: [...notes, { stage: 'search', note: 'Ищу нормы в ГПК' }] }, 2000);
  expect(log).toEqual([{ stage: 'read', t: 0, note: 'Разбираю вопрос' }, { stage: 'search', t: 1000, note: 'Ищу нормы в ТК' }, { stage: 'search', t: 2000, note: 'Ищу нормы в ГПК' }]);
});
