import { stageTimes } from './Thinking';

test('время этапа — до начала следующего, последнего — до конца; перевод считается сверкой', () => {
  const log = [{ stage: 'read', t: 0 }, { stage: 'search', t: 2000 }, { stage: 'check', t: 9000 }, { stage: 'translate', t: 12000 }];
  expect(stageTimes(log, 15000)).toEqual([{ i: 0, sec: 2 }, { i: 1, sec: 7 }, { i: 3, sec: 6 }]);
});

test('этапов, о которых сервер не сообщал, в ходе работы нет', () => {
  expect(stageTimes([], 5000)).toEqual([]);
  expect(stageTimes([{ stage: 'unknown', t: 0 }], 5000)).toEqual([]);
});
