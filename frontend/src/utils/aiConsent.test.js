import { vi } from 'vitest';
import api from '../services/api';
import { AI_REQUEST } from './aiConsent';

let me;
const sent = vi.fn(async (config) => ({ data: config.url === '/auth/me' ? { user: me } : {}, status: 200, statusText: 'OK', headers: {}, config }));
const asked = () => sent.mock.calls.filter(([c]) => c.url !== '/auth/me').length;
beforeAll(() => { api.defaults.adapter = sent; });
afterEach(() => { delete window.Capacitor; localStorage.clear(); sent.mockClear(); });
const signedIn = (user) => { localStorage.setItem('token', 't'); localStorage.setItem('user', JSON.stringify(user)); me = user; };

test('в списке — запросы, что несут данные человека к ИИ, а не любые', () => {
  ['/client/ai-chat/message', '/ai/guest', '/client/cases/analyze', '/client/cases/7/analyze', '/matters/3/case/board/ask', '/client/documents/9/ai-check', '/consultations/1/documents/2/ai-analysis', '/drafts', '/lawyer/profile/linkedin-pdf']
    .forEach((url) => expect(AI_REQUEST.test(url)).toBe(true));
  ['/ai/guest/claim', '/client/ai-chat/conversations', '/client/documents', '/drafts/docx', '/auth/login'].forEach((url) => expect(AI_REQUEST.test(url)).toBe(false));
});

test.each([[false], [null]])('ответ %s — к ИИ ничего не уходит, остальное работает', async (aiConsent) => {
  signedIn({ id: 1, aiConsent });
  const off = vi.fn();
  window.addEventListener('ai-consent:off', off);
  await expect(api.post('/client/ai-chat/message', {})).rejects.toMatchObject({ code: 'ERR_CANCELED' });
  window.removeEventListener('ai-consent:off', off);
  expect(asked()).toBe(0);
  expect(off).toHaveBeenCalledTimes(1);
  await api.post('/client/documents', {});
  expect(asked()).toBe(1);
});

test('согласен — уходит; включил на другом устройстве — тоже; сервер ещё без поля — как раньше', async () => {
  signedIn({ id: 1, aiConsent: true });
  await api.post('/client/ai-chat/message', {});
  signedIn({ id: 1, aiConsent: false }); me = { id: 1, aiConsent: true };
  await api.post('/client/ai-chat/message', {});
  signedIn({ id: 1 });
  await api.post('/client/ai-chat/message', {});
  expect(asked()).toBe(3);
});

test('не узнали ответ — не шлём; гость на сайте спрашивает, в приложении нет', async () => {
  signedIn({ id: 1 }); me = undefined;
  await expect(api.post('/client/ai-chat/message', {})).rejects.toMatchObject({ code: 'ERR_CANCELED' });
  localStorage.clear();
  await api.post('/ai/guest', {});
  window.Capacitor = { isNativePlatform: () => true };
  await expect(api.post('/ai/guest', {})).rejects.toMatchObject({ code: 'ERR_CANCELED' });
  expect(asked()).toBe(1);
});
