import React from 'react';
import { vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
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
  render(<Provider store={store}><LanguageProvider><MemoryRouter initialEntries={[url]}><Page /></MemoryRouter></LanguageProvider></Provider>);
};

beforeEach(() => { vi.clearAllMocks(); api.get.mockResolvedValue({ data: {} }); });

test('мёртвая ссылка: после ответа сервера предлагает новую, а не форму', async () => {
  api.post.mockRejectedValue({ response: { status: 400, data: { code: 'RESET_TOKEN_INVALID', error: 'Недействительная или просроченная ссылка для сброса' } } });
  renderAt('/reset-password?token=old', ResetPasswordPage);
  fireEvent.change(screen.getByLabelText('Новый пароль'), { target: { value: 'Passw0rd!x' } });
  fireEvent.change(screen.getByLabelText(/Подтвердите пароль/), { target: { value: 'Passw0rd!x' } });
  fireEvent.click(screen.getByRole('button', { name: /Сохранить пароль/ }));
  expect(await screen.findByRole('button', { name: /Запросить новую ссылку/ })).toBeTruthy();
  expect(screen.queryByLabelText('Новый пароль')).toBeNull();
});

test('слабый пароль (400 без кода) оставляет форму', async () => {
  api.post.mockRejectedValue({ response: { status: 400, data: { error: 'Пароль слишком простой' } } });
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
