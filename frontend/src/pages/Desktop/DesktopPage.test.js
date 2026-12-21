import { systemOf } from './DesktopPage';

test('страница программы узнаёт систему посетителя', () => {
  expect(systemOf({ platform: 'MacIntel', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })).toBe('mac');
  expect(systemOf({ userAgentData: { platform: 'Windows' } })).toBe('win');
  expect(systemOf({ platform: 'iPhone', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' })).toBe('phone'); // iPhone пишет «Mac OS X», но это телефон
  expect(systemOf({ platform: 'Linux x86_64', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe('other');
});
