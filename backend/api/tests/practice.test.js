const { practiceOf } = require('../src/services/matterService');

// Чистый расчёт без базы: дни и недели по Ташкенту, долг по возрасту, клиенты по выручке
test('практика: время по дням, долг по возрасту, клиенты и недели', () => {
  const now = Date.parse('2026-12-19T10:00:00+05:00'); // суббота
  const ago = (d, h = 0) => new Date(now - d * 864e5 - h * 3600000).toISOString();
  const rows = [
    { client: { id: 'a', name: 'Каримова' },
      entries: [{ startedAt: ago(0), minutes: 60, offReport: false }, { startedAt: ago(0), minutes: 15, offReport: true }, { startedAt: ago(40), minutes: 30, offReport: false }],
      invoices: [{ amount: 100, status: 'paid', createdAt: ago(10), paidAt: ago(1) }, { amount: 50, status: 'sent', createdAt: ago(3) }, { amount: 70, status: 'disputed', createdAt: ago(45) }, { amount: 999, status: 'cancelled', createdAt: ago(2) }] },
    { client: { id: 'b', name: 'Юсупов' }, entries: [{ startedAt: '2026-12-17T20:30:00Z', minutes: 20, offReport: false }], invoices: [] },
  ];
  const p = practiceOf(rows, 30, now);
  expect(p.days).toHaveLength(30);
  expect(p.days.at(-1)).toEqual({ date: '2026-12-19', billed: 60, off: 15 });
  expect(p.days.find((d) => d.date === '2026-12-18').billed).toBe(20); // 20:30 UTC — уже 18-е в Ташкенте
  expect(p.aging).toEqual([{ key: 'week', sum: 50, count: 1 }, { key: 'month', sum: 0, count: 0 }, { key: 'older', sum: 70, count: 1 }]);
  expect(p.clients.map((c) => [c.name, c.minutes, c.billed, c.paid])).toEqual([['Каримова', 105, 220, 100], ['Юсупов', 20, 0, 0]]);
  expect(p.weeks).toHaveLength(8);
  expect(p.weeks.at(-1)).toMatchObject({ week: '2026-12-14', issued: 50, paid: 100 }); // оплата попадает в неделю оплаты
  expect(practiceOf(rows, 'x', now).span).toBe(30);
});
