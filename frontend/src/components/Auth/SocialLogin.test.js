import React from 'react';
import { vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import api from '../../services/api';
import { LanguageProvider } from '../../i18n';
import SocialLogin, { socialButtons, takeGoogleReturn, takeTelegramReturn, telegramAuthUrl } from './SocialLogin';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const config = { google: { enabled: true }, telegram: { enabled: true, botId: '42' }, apple: { enabled: true }, linkedin: { enabled: true } };
const asApp = () => { window.Capacitor = { isNativePlatform: () => true, Plugins: { Browser: { close: vi.fn(() => Promise.resolve()) } } }; };
const b64 = (value) => btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

afterEach(() => { delete window.Capacitor; window.history.replaceState(null, '', '/'); vi.clearAllMocks(); });

test('в приложении Google, Telegram и LinkedIn', () => {
  expect(socialButtons(config, 'client')).toEqual(['google', 'telegram', 'apple', 'linkedin']);
  asApp();
  expect(socialButtons(config, 'client')).toEqual(['google', 'telegram', 'linkedin']);
  expect(socialButtons(config, 'lawyer')).toEqual(['google', 'telegram', 'linkedin']);
});

test('Google в приложении: системный браузер получает только sha256 секрета, код из ссылки входит вместе с секретом', async () => {
  const open = vi.fn(() => Promise.resolve());
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { Browser: { open, close: vi.fn(() => Promise.resolve()), addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })) } } };
  const { findByText, unmount } = render(<LanguageProvider><SocialLogin config={config} role="client" onSuccess={vi.fn()} onError={vi.fn()} /></LanguageProvider>);
  (await findByText(/Google/)).click();
  await waitFor(() => expect(open).toHaveBeenCalled());
  const url = new URL(open.mock.calls[0][0].url);
  expect(url.pathname).toBe('/oauth/google-app');
  const verifier = localStorage.getItem('google-app-verifier');
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  expect(url.hash).toBe(`#c=${hash}`);
  unmount();
  api.post.mockResolvedValue({ data: { token: 't' } });
  const onSuccess = vi.fn();
  window.history.replaceState(null, '', '/login#gAppCode=abc_DEF-1');
  render(<LanguageProvider><SocialLogin config={config} role="client" onSuccess={onSuccess} onError={vi.fn()} /></LanguageProvider>);
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith({ token: 't' }));
  expect(api.post).toHaveBeenCalledWith('/auth/google', expect.objectContaining({ appCode: 'abc_DEF-1', verifier }));
  expect(window.location.hash).toBe('');
  expect(takeGoogleReturn()).toBeNull();
  expect(localStorage.getItem('google-app-verifier')).toBeNull();
  // приложение уже стоит на /login: ссылка меняет только #…
  localStorage.setItem('google-app-verifier', 'v2');
  window.history.replaceState(null, '', '/login#gAppCode=second');
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await waitFor(() => expect(api.post).toHaveBeenCalledWith('/auth/google', expect.objectContaining({ appCode: 'second', verifier: 'v2' })));
});

test('на iPhone в приложении есть Apple: системное окно, sha256 nonce в окне, сам nonce — серверу', async () => {
  const signIn = vi.fn(() => Promise.resolve({ idToken: 'id.tok', givenName: 'Анна', familyName: 'К' }));
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { AppleLogin: { signIn } } };
  expect(socialButtons(config, 'client')).toEqual(['apple', 'google', 'telegram', 'linkedin']);
  api.post.mockResolvedValue({ data: { token: 't' } });
  const onSuccess = vi.fn();
  const { findByText } = render(<LanguageProvider><SocialLogin config={config} role="client" onSuccess={onSuccess} onError={vi.fn()} /></LanguageProvider>);
  (await findByText(/Apple/)).click();
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith({ token: 't' }));
  const [, body] = api.post.mock.calls.find(([url]) => url === '/auth/apple');
  expect(body).toMatchObject({ idToken: 'id.tok', user: { name: { firstName: 'Анна', lastName: 'К' } } });
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body.nonce)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  expect(signIn).toHaveBeenCalledWith({ nonce: hash });
  window.Capacitor.getPlatform = () => 'android';
  expect(socialButtons(config, 'client')).toEqual(['google', 'telegram', 'linkedin']);
});

test('окно Telegram открывается от имени сайта и возвращает на страницу возврата с ролью', () => {
  const url = new URL(telegramAuthUrl('42', 'lawyer'));
  expect(url.origin + url.pathname).toBe('https://oauth.telegram.org/auth');
  expect(url.searchParams.get('bot_id')).toBe('42');
  expect(url.searchParams.get('return_to')).toBe(`${url.searchParams.get('origin')}/telegram-return.html?role=lawyer`);
});

test('ответ Telegram из адреса читается один раз, отказ и мусор — не вход', () => {
  window.history.replaceState(null, '', `/login#tgAuthResult=${b64({ id: 7, first_name: 'Ali', auth_date: 1, hash: 'h' })}`);
  expect(takeTelegramReturn()).toMatchObject({ id: 7, hash: 'h' });
  expect(window.location.hash).toBe('');
  expect(takeTelegramReturn()).toBeNull();
  window.history.replaceState(null, '', `/login#tgAuthResult=${b64(false)}`);
  expect(takeTelegramReturn()).toBeNull();
  window.history.replaceState(null, '', '/login#tgAuthResult=%%%');
  expect(takeTelegramReturn()).toBeNull();
});

test('приложение открылось ссылкой с ответом Telegram — браузер закрыт, вход отправлен с ролью', async () => {
  asApp();
  api.post.mockResolvedValue({ data: { token: 't' } });
  const onSuccess = vi.fn();
  window.history.replaceState(null, '', `/login?role=lawyer#tgAuthResult=${b64({ id: 7, auth_date: 1, hash: 'h' })}`);
  render(<LanguageProvider><SocialLogin config={config} role="lawyer" onSuccess={onSuccess} onError={vi.fn()} /></LanguageProvider>);
  await waitFor(() => expect(onSuccess).toHaveBeenCalledWith({ token: 't' }));
  expect(window.Capacitor.Plugins.Browser.close).toHaveBeenCalled();
  expect(api.post).toHaveBeenCalledWith('/auth/telegram', expect.objectContaining({ id: 7, hash: 'h', role: 'lawyer', acceptedTerms: true }));
});

// В 1.0 LinkedIn в приложении скрыт (invalid_client на бою); вернуть тест вместе с кнопкой
test.skip('LinkedIn в приложении открывается в браузере телефона через страницу сайта, а не уводит само приложение', async () => {
  const open = vi.fn(() => Promise.resolve());
  window.Capacitor = { isNativePlatform: () => true, Plugins: { Browser: { open, addListener: vi.fn(() => Promise.resolve({ remove: vi.fn() })) } } };
  api.post.mockResolvedValue({ data: { authorizationUrl: 'https://www.linkedin.com/oauth/v2/authorization?state=s', binding: 'b' } });
  const { findByText } = render(<LanguageProvider><SocialLogin config={config} role="lawyer" onSuccess={vi.fn()} onError={vi.fn()} /></LanguageProvider>);
  (await findByText(/LinkedIn/)).click();
  await waitFor(() => expect(open).toHaveBeenCalled());
  const { url } = open.mock.calls[0][0];
  expect(url).toMatch(/\/linkedin-app\.html#go=/);
  expect(decodeURIComponent(url.split('#go=')[1])).toBe('https://www.linkedin.com/oauth/v2/authorization?state=s');
});
