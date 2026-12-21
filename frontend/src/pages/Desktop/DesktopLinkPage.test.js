import { codeOf } from './DesktopLinkPage';

test('код из адреса: регистр и мусор не мешают, чужая длина — нет кода', () => {
  expect(codeOf('bcdf-7kq2')).toBe('BCDF-7KQ2');
  expect(codeOf(' BCDF7KQ2 ')).toBe('BCDF-7KQ2');
  expect(codeOf('BCDF-7KQ')).toBe('');
  expect(codeOf(null)).toBe('');
  expect(codeOf('<script>alert(1)</script>')).toBe('');
});
