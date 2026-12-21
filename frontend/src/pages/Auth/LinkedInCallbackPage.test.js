import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { vi } from 'vitest';
import api from '../../services/api';
import LinkedInCallbackPage from './LinkedInCallbackPage';

vi.mock('react-redux', async (real) => ({ ...(await real()), useDispatch: () => vi.fn() }));
vi.mock('../../services/api', () => ({ default: { post: vi.fn() } }));
vi.mock('../../i18n', async (real) => ({ ...(await real()), useTranslation: () => ({ t: (k) => k }) }));

const open = (hash) => {
  window.history.replaceState({}, '', `/oauth/linkedin${hash}`);
  render(<MemoryRouter initialEntries={['/oauth/linkedin']}><Routes>
    <Route path="/oauth/linkedin" element={<LinkedInCallbackPage />} />
    <Route path="/login" element={<p>login-page</p>} />
    <Route path="/settings" element={<p>settings-page</p>} />
  </Routes></MemoryRouter>);
};
beforeEach(() => vi.clearAllMocks());

test('отмена в LinkedIn: свой заголовок, «Повторить» ведёт ко входу', () => {
  open('#error=cancelled');
  expect(screen.getByText('linkedinBack.cancelledTitle')).toBeTruthy();
  fireEvent.click(screen.getByText('common.retry'));
  expect(screen.getByText('login-page')).toBeTruthy();
});

test('почта уже на сайте: «Войти по почте»; сбой привязки возвращает в настройки', async () => {
  api.post.mockRejectedValueOnce({ response: { data: { code: 'ACCOUNT_LINK_REQUIRED' } } });
  open('#ticket=t1&mode=register');
  fireEvent.click(await screen.findByText('linkedinBack.byEmail'));
  expect(screen.getByText('login-page')).toBeTruthy();
});

test('сбой привязки из настроек возвращает в настройки', async () => {
  api.post.mockRejectedValueOnce(new Error('400'));
  open('#ticket=t2&mode=link');
  fireEvent.click(await screen.findByText('linkedinBack.toSettings'));
  await waitFor(() => expect(screen.getByText('settings-page')).toBeTruthy());
});
