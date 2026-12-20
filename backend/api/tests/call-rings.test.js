const { createCallRings } = require('../src/socket/callRings');

const ring = { callerId: 'lawyer', calleeId: 'client', callerName: 'Иван', socketId: 's1' };
beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('не взяли трубку — один пропущенный', () => {
  const silent = jest.fn();
  const rings = createCallRings(silent, 1000);
  rings.start('c1', ring);
  rings.start('c1', ring); // перезвонил, не дождавшись
  jest.advanceTimersByTime(5000);
  expect(silent).toHaveBeenCalledTimes(1);
  expect(rings.cancelled('c1', 'lawyer')).toBeNull();
});

test('ответили — пропущенного нет, второе устройство уже ничего не решает', () => {
  const silent = jest.fn();
  const rings = createCallRings(silent, 1000);
  rings.start('c1', ring);
  expect(rings.answered('c1', 'lawyer')).toBeNull(); // звонящий не может ответить сам себе
  expect(rings.answered('c1', 'client')).toMatchObject({ callerName: 'Иван' });
  expect(rings.answered('c1', 'client')).toBeNull();
  jest.advanceTimersByTime(5000);
  expect(silent).not.toHaveBeenCalled();
});

test('отклонить с экрана телефона можно только с ключом этого звонка и один раз', () => {
  const rings = createCallRings(jest.fn(), 1000);
  rings.start('c1', { ...ring, key: 'k1' });
  rings.start('c2', ring);
  expect(rings.declined('c1', 'чужой')).toBeNull();
  expect(rings.declined('c2', undefined)).toBeNull();
  expect(rings.declined('c1', 'k1')).toMatchObject({ callerId: 'lawyer' });
  expect(rings.declined('c1', 'k1')).toBeNull();
});

test('звонящий закрыл вкладку — вызов снимается', () => {
  const rings = createCallRings(jest.fn(), 1000);
  rings.start('c1', ring);
  expect(rings.dropped('другой')).toBeNull();
  expect(rings.dropped('s1')).toMatchObject({ consultationId: 'c1', ring: { calleeId: 'client' } });
  expect(rings.dropped('s1')).toBeNull();
});
