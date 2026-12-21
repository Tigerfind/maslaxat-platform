import React from 'react';
import { vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import authReducer from '../../store/slices/authSlice';
import api from '../../services/api';
import LoginPage from './LoginPage';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn() } }));
vi.mock('../../components/Auth/SocialLogin', () => ({ default: () => null, socialButtons: () => [], useSocialConfig: () => ({}) }));

beforeEach(() => vi.clearAllMocks());

const renderLogin = () => {
  localStorage.setItem('language', 'ru');
  localStorage.setItem('language-chosen', '1');
  const store = configureStore({ reducer: { auth: authReducer } });
  return render(<Provider store={store}><LanguageProvider><MemoryRouter initialEntries={['/login']}><LoginPage /></MemoryRouter></LanguageProvider></Provider>);
};

test('пароль кириллицей: подсказка про раскладку только после ошибки входа', async () => {
  api.post.mockRejectedValueOnce({ response: { data: { error: 'Неверный email или пароль' } } });
  const { container } = renderLogin();
  fireEvent.change(container.querySelector('input[name=email]'), { target: { name: 'email', value: 'client@maslaxat.uz' } });
  fireEvent.change(container.querySelector('#login-password'), { target: { name: 'password', value: 'сдшуте123' } });
  expect(screen.queryByText(/русскими буквами/)).toBeNull();
  fireEvent.click(container.querySelector('.login-submit'));
  expect(await screen.findByText(/русскими буквами/)).toBeInTheDocument();
});

test('в приложении на входе нет ссылки «Администратор», на сайте есть', () => {
  const site = renderLogin();
  expect(site.container.querySelector('.login-foot button')).not.toBeNull();
  site.unmount();
  window.Capacitor = { isNativePlatform: () => true };
  const app = renderLogin();
  expect(app.container.querySelector('.login-foot button')).toBeNull();
  delete window.Capacitor;
});

// Пустая форма: «Войти» не серая, а по нажатию показывает, какое поле заполнить (автозаполнение на телефоне не всегда будит кнопку)
test('«Войти» нажимается при пустых полях и подсвечивает их, запрос не уходит', () => {
  localStorage.setItem('language', 'ru');
  localStorage.setItem('language-chosen', '1');
  const store = configureStore({ reducer: { auth: authReducer } });
  const { container } = render(
    <Provider store={store}><LanguageProvider><MemoryRouter initialEntries={['/login']}><LoginPage /></MemoryRouter></LanguageProvider></Provider>,
  );
  const submit = container.querySelector('.login-submit');
  expect(submit).not.toBeDisabled();
  fireEvent.click(submit);
  expect(screen.getAllByRole('alert').length).toBeGreaterThanOrEqual(2);
  expect(api.post).not.toHaveBeenCalled();
});
