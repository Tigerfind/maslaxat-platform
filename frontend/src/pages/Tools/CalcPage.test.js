import { brvSum } from './CalcPage';

test('БРВ в сумы: дробь через запятую, мусор даёт ноль', () => {
  expect(brvSum('20', 440000)).toBe(8800000);
  expect(brvSum('0,5', 440000)).toBe(220000);
  expect(brvSum('', 440000)).toBe(0);
  expect(brvSum('1.2.3', 440000)).toBe(0);
});

test('госпошлина: процент от цены иска, не меньше 1 БРВ, жалоба — половина', async () => {
  const { courtFee } = await import('./calcMath');
  expect(courtFee({ court: 'civil', price: '50 000 000', brv: 440000 })).toBe(2000000);
  expect(courtFee({ court: 'economic', price: 50000000, brv: 440000 })).toBe(1000000);
  expect(courtFee({ court: 'civil', price: 1000000, brv: 440000 })).toBe(440000); // 4% меньше 1 БРВ
  expect(courtFee({ court: 'civil', price: 1000000, brv: 440000, appeal: true })).toBe(220000);
  expect(courtFee({ court: 'civil', price: 'abc', brv: 440000 })).toBe(0);
});

test('подсказка о сроке жалобы: только когда речь о решении суда', async () => {
  const { decisionHint, calcLink } = await import('./calcMath');
  expect(decisionHint('Как расторгнуть договор аренды?')).toBeNull();
  expect(decisionHint('Суд вынес решение не в мою пользу, что делать')).toEqual({ date: null, court: null });
  const hint = decisionHint('Экономический суд 5.12.2026 принял решение о взыскании');
  expect(hint).toEqual({ date: '2026-12-05', court: 'economic' });
  expect(calcLink(hint)).toBe('/calc?tool=appeal&date=2026-12-05&court=economic');
  expect(calcLink({ date: null, court: null })).toBe('/calc?tool=appeal');
});

test('сетка месяца начинается с понедельника', async () => {
  const { monthCells } = await import('../../components/UI/MonthGrid');
  const dec = monthCells(2026, 11); // 1 декабря 2026 — вторник
  expect(dec.slice(0, 3)).toEqual([null, '2026-12-01', '2026-12-02']);
  expect(dec[dec.length - 1]).toBe('2026-12-31');
  expect(monthCells(2027, 1).filter(Boolean)).toHaveLength(28);
});
