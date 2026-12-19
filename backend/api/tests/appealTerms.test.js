const { appealTerms } = require('../src/services/appealTerms');

const now = new Date('2026-12-18T10:00:00Z');

test('ГПК: 20 дней на апелляцию, сила на следующий день, кассация 6 месяцев', () => {
  const r = appealTerms({ court: 'civil', decision: '2026-12-01' }, now);
  expect(r.appeal).toMatchObject({ date: '2026-12-21', movedFrom: null, daysLeft: 3 });
  expect(r.legalForce).toEqual({ date: '2026-12-22', byRuling: false });
  expect(r.cassation.date).toBe('2027-06-22');
});

test('срок с выходного и праздника переносится на рабочий день', () => {
  // 12.12.2026 + 20 дней = 1 января (праздник, пятница) → понедельник 4 января
  expect(appealTerms({ court: 'civil', decision: '2026-12-12' }, now).appeal).toMatchObject({ date: '2027-01-04', movedFrom: '2027-01-01' });
});

test('ЭПК: месяц, конец месяца не перескакивает, особый срок 10 дней', () => {
  expect(appealTerms({ court: 'economic', decision: '2027-01-31' }, now).appeal.date).toBe('2027-03-01'); // 28 февраля — воскресенье
  expect(appealTerms({ court: 'economic', decision: '2026-12-01', special: true }, now).appeal.date).toBe('2026-12-11');
});

test('после апелляции кассация считается от постановления', () => {
  const r = appealTerms({ court: 'admin', decision: '2026-10-01', ruling: '2026-11-16' }, now);
  expect(r.legalForce).toEqual({ date: '2026-11-16', byRuling: true });
  expect(r.cassation).toMatchObject({ date: '2026-12-16', daysLeft: -2 });
});

test('сегодня считается по Ташкенту, а не по UTC', () => {
  expect(appealTerms({ court: 'civil', decision: '2026-12-01' }, new Date('2026-12-18T20:00:00Z')).today).toBe('2026-12-19');
});

test('мусор на входе — ошибка, а не неверный срок', () => {
  expect(() => appealTerms({ court: 'x', decision: '2026-12-01' })).toThrow();
  expect(() => appealTerms({ court: 'civil', decision: '2026-02-31' })).toThrow();
  expect(() => appealTerms({ court: 'civil', decision: '2026-12-01', ruling: '2026-11-01' })).toThrow();
});

test('давность: три года по общему правилу, конец месяца, без срока для вреда здоровью', () => {
  const { limitation } = require('../src/services/appealTerms');
  const now = new Date('2026-12-18T10:00:00+05:00');
  expect(limitation({ kind: 'general', from: '2024-03-10' }, now)).toMatchObject({ date: '2027-03-10', daysLeft: 82, ref: 'ГК РУз, ст. 150' });
  expect(limitation({ kind: 'laborReinstate', from: '2026-11-30' }, now).date).toBe('2027-02-28'); // 30 февраля нет
  expect(limitation({ kind: 'laborOther', from: '2026-01-15' }, now).daysLeft).toBeLessThan(0);
  expect(limitation({ kind: 'harm' }, now)).toMatchObject({ term: null, ref: 'ГК РУз, ст. 163' });
  expect(() => limitation({ kind: 'general', from: '2027-01-01' }, now)).toThrow('не наступила');
  expect(() => limitation({ kind: 'nope', from: '2026-01-01' }, now)).toThrow('вид требования');
});
