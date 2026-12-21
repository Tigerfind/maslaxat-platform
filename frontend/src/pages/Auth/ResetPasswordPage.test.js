import React from 'react';
import { vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import authReducer from '../../store/slices/authSlice';
import api from '../../services/api';
import ResetPasswordPage from './ResetPasswordPage';
import ForgotPasswordPage from './ForgotPasswordPage';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const renderAt = (url, Page) => {
  localStorage.setItem('language', 'ru');
  const store = configureStore({ reducer: { auth: authReducer } });
  render(<Provider store={store}><LanguageProvider><MemoryRouter initialEntries={[url]}><Routes>
    <Route path="*" element={<Page />} />
    <Route path="/start" element={<p>кабинет клиента</p>} />
    <Route path="/login" element={<p>шаг кода 2FA</p>} />
  </Routes></MemoryRouter></LanguageProvider></Provider>);
  return store;
};

const fill = () => {
  fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'Passw0rd!x' } });
  fireEvent.change(screen.getByLabelText(/Подтвердите пароль/), { target: { value: 'Passw0rd!x' } });
  fireEvent.click(screen.getByRole('button', { name: /Сохранить пароль/ }));
};

test('после смены пароля сразу открывается кабинет', async () => {
  onSave(() => Promise.resolve({ data: { token: 't', role: 'client', user: { id: 'u', role: 'client', name: 'Ann' } } }));
  const store = renderAt('/reset-password?token=ok', ResetPasswordPage);
  fill();
  expect(await screen.findByText('кабинет клиента')).toBeTruthy();
  expect(store.getState().auth.isAuthenticated).toBe(true);
});

test('с 2FA после смены пароля ведёт на шаг кода, не в кабинет', async () => {
  onSave(() => Promise.resolve({ data: { twoFactorRequired: true, tempToken: 'tmp' } }));
  const store = renderAt('/reset-password?token=ok', ResetPasswordPage);
  fill();
  expect(await screen.findByText('шаг кода 2FA')).toBeTruthy();
  expect(store.getState().auth.isAuthenticated).toBe(false);
});

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: {} });
  api.post.mockImplementation((url) => (url === '/auth/reset-password/check' ? Promise.resolve({ data: { valid: true } }) : Promise.reject(new Error('unmocked'))));
});
const onSave = (impl) => {
  api.post.mockImplementation((url, body) => (url === '/auth/reset-password/check' ? Promise.resolve({ data: { valid: true } }) : impl(url, body)));
};

test('мёртвая ссылка видна сразу при открытии, без ввода пароля', async () => {
  api.post.mockImplementation((url) => (url === '/auth/reset-password/check' ? Promise.resolve({ data: { valid: false } }) : Promise.reject(new Error('should not save'))));
  renderAt('/reset-password?token=old', ResetPasswordPage);
  expect(await screen.findByRole('button', { name: /Запросить новую ссылку/ })).toBeTruthy();
  expect(screen.queryByLabelText('Новый пароль')).toBeNull();
});

test('проверка не удалась по сети — форма остаётся', async () => {
  api.post.mockImplementation(() => Promise.reject(new Error('network')));
  renderAt('/reset-password?token=ok', ResetPasswordPage);
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.getByLabelText('Новый пароль')).toBeTruthy();
});

test('мёртвая ссылка: после ответа сервера предлагает новую, а не форму', async () => {
  onSave(() => Promise.reject({ response: { status: 400, data: { code: 'RESET_TOKEN_INVALID', error: 'Недействительная или просроченная ссылка для сброса' } } }));
  renderAt('/reset-password?token=old', ResetPasswordPage);
  fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'Passw0rd!x' } });
  fireEvent.change(screen.getByLabelText(/Подтвердите пароль/), { target: { value: 'Passw0rd!x' } });
  fireEvent.click(screen.getByRole('button', { name: /Сохранить пароль/ }));
  expect(await screen.findByRole('button', { name: /Запросить новую ссылку/ })).toBeTruthy();
  expect(screen.queryByLabelText('Новый пароль')).toBeNull();
});

test('слабый пароль (400 без кода) оставляет форму', async () => {
  onSave(() => Promise.reject({ response: { status: 400, data: { error: 'Пароль слишком простой' } } }));
  renderAt('/reset-password?token=ok', ResetPasswordPage);
  fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'aaaaaaaa' } });
  fireEvent.change(screen.getByLabelText(/Подтвердите пароль/), { target: { value: 'aaaaaaaa' } });
  fireEvent.click(screen.getByRole('button', { name: /Сохранить пароль/ }));
  expect(await screen.findByText('Пароль слишком простой')).toBeTruthy();
  expect(screen.getByLabelText('Новый пароль')).toBeTruthy();
});

test('сброс: почта выключена — сразу говорит, формы нет', async () => {
  api.get.mockResolvedValue({ data: { email: false } });
  renderAt('/forgot-password', ForgotPasswordPage);
  expect(await screen.findByText(/не можем отправить письмо для сброса/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Отправить ссылку/ })).toBeNull();
});
