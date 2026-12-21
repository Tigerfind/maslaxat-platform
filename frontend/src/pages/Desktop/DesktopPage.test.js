import { pickBuild } from './DesktopPage';

test('кнопка «Скачать» — под этот компьютер; на телефоне — нет', () => {
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15';
  expect(pickBuild({ userAgent: mac, platform: 'MacIntel' })).toBe('mac'); // Safari архитектуру не говорит: Apple-чип
  expect(pickBuild({ userAgent: mac, platform: 'macOS', arch: 'arm' })).toBe('mac');
  expect(pickBuild({ userAgent: mac, platform: 'macOS', arch: 'x86' })).toBe('macIntel');
  expect(pickBuild({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', platform: 'Win32' })).toBe('win');
  expect(pickBuild({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', platform: 'iPhone' })).toBeNull();
  expect(pickBuild({ userAgent: 'Mozilla/5.0 (Linux; Android 15)', platform: 'Linux armv8l', mobile: true })).toBeNull();
  expect(pickBuild({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', platform: 'Linux x86_64' })).toBeNull();
});
