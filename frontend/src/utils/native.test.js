import { vi } from 'vitest';
import { shareFile } from './native';

test('приложение пишет файл в память телефона и открывает «Поделиться»', async () => {
  const writeFile = vi.fn(async () => ({ uri: 'file:///cache/a.docx' })), share = vi.fn(async () => {});
  window.Capacitor = { Plugins: { Filesystem: { writeFile }, Share: { share } } };
  const was = global.fetch; global.fetch = async () => ({ blob: async () => new Blob(['привет']) });
  await shareFile('blob:x', 'Иск/1.docx');
  expect(writeFile).toHaveBeenCalledWith({ path: 'Иск_1.docx', data: btoa(unescape(encodeURIComponent('привет'))), directory: 'CACHE' });
  expect(share).toHaveBeenCalledWith({ title: 'Иск/1.docx', url: 'file:///cache/a.docx' });
  global.fetch = was; delete window.Capacitor;
});

test('на iPhone тема страницы уходит в систему: тёмная клавиатура при тёмной теме', async () => {
  const setBars = vi.fn(async () => {});
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { AppLook: { setBars } } };
  const { startNative } = await import('./native');
  document.documentElement.style.setProperty('--canvas', '#0e0f11');
  document.documentElement.setAttribute('data-theme', 'dark');
  startNative();
  expect(setBars).toHaveBeenLastCalledWith({ color: '#0e0f11', dark: true });
  document.documentElement.removeAttribute('data-theme'); document.documentElement.classList.remove('in-app'); delete window.Capacitor;
});
