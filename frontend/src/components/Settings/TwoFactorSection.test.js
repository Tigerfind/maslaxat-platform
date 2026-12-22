import { vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import api from '../../services/api';
import auth, { loginSuccess } from '../../store/slices/authSlice';
import { LanguageProvider } from '../../i18n';
import TwoFactorSection from './TwoFactorSection';

const show = (role) => {
  const store = configureStore({ reducer: { auth } });
  store.dispatch(loginSuccess({ user: { id: 'u' }, token: 'old', role }));
  return { store, ...render(<Provider store={store}><LanguageProvider><TwoFactorSection /></LanguageProvider></Provider>) };
};
afterEach(() => vi.restoreAllMocks());

test.each(['client', 'lawyer'])('%s: включает по коду, видит резервные коды, вход продолжается с новым токеном', async (role) => {
  vi.spyOn(api, 'get').mockResolvedValue({ data: { enabled: false } });
  const post = vi.spyOn(api, 'post')
    .mockResolvedValueOnce({ data: { secret: 'KEY', qrDataUrl: 'data:image/png;base64,AA' } })
    .mockResolvedValueOnce({ data: { token: 'new', backupCodes: ['AAAA-1111'] } });
  const { store, findByText, getByPlaceholderText } = show(role);
  fireEvent.click(await findByText('Включить'));
  await findByText('KEY');
  fireEvent.change(getByPlaceholderText('123456'), { target: { value: '654321' } });
  fireEvent.click(await findByText('Подтвердить и включить'));
  await findByText('AAAA-1111');
  expect(post).toHaveBeenLastCalledWith('/2fa/enable', { token: '654321' });
  expect(store.getState().auth.token).toBe('new');
});

test('сервер не ответил: вместо пустого места — причина и «Повторить»', async () => {
  vi.spyOn(api, 'get').mockRejectedValueOnce(new Error('нет сети')).mockResolvedValueOnce({ data: { enabled: true } });
  const { findByText } = show('client');
  await findByText('Не удалось узнать, включён ли двухэтапный вход');
  fireEvent.click(await findByText('Повторить'));
  await findByText('Отключить');
});
