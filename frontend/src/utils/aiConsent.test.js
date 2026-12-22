import { vi } from 'vitest';
import api from '../services/api';
import { AI_REQUEST } from './aiConsent';

const sent = vi.fn(async (config) => ({ data: {}, status: 200, statusText: 'OK', headers: {}, config }));
beforeAll(() => { api.defaults.adapter = sent; });
afterEach(() => { delete window.Capacitor; localStorage.clear(); sent.mockClear(); });
const asApp = () => { window.Capacitor = { isNativePlatform: () => true }; };
const answerWith = (yes) => {
  const on = (e) => { window.removeEventListener('ai-consent:ask', on); e.detail(yes); };
  window.addEventListener('ai-consent:ask', on);
};

test('в списке — запросы, что несут данные человека к ИИ, а не любые', () => {
  ['/client/ai-chat/message', '/ai/guest', '/client/cases/analyze', '/client/cases/7/analyze', '/matters/3/case/board/ask', '/client/documents/9/ai-check', '/consultations/1/documents/2/ai-analysis', '/drafts', '/lawyer/profile/linkedin-pdf']
    .forEach((url) => expect(AI_REQUEST.test(url)).toBe(true));
  ['/ai/guest/claim', '/client/ai-chat/conversations', '/client/documents', '/drafts/docx', '/auth/login'].forEach((url) => expect(AI_REQUEST.test(url)).toBe(false));
});

test('приложение: «Не сейчас» — запрос к ИИ не уходит; «Согласен» — уходит, и второй раз не спрашиваем', async () => {
  asApp();
  answerWith(false);
  await expect(api.post('/client/ai-chat/message', {})).rejects.toMatchObject({ code: 'ERR_CANCELED' });
  expect(sent).not.toHaveBeenCalled();
  answerWith(true);
  await api.post('/client/ai-chat/message', {});
  await api.post('/ai/guest', {});
  expect(sent).toHaveBeenCalledTimes(2);
});

test('сайт и запросы не к ИИ — без экрана согласия', async () => {
  const ask = vi.fn();
  window.addEventListener('ai-consent:ask', ask);
  await api.post('/client/ai-chat/message', {});
  asApp();
  await api.post('/client/documents', {});
  window.removeEventListener('ai-consent:ask', ask);
  expect(ask).not.toHaveBeenCalled();
  expect(sent).toHaveBeenCalledTimes(2);
});
