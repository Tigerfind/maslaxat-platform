import { vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { toast } from 'react-toastify';
import api from '../services/api';
import auth, { loginSuccess } from '../store/slices/authSlice';
import { LanguageProvider } from '../i18n';
import useSignOut from './useSignOut';

let store, signOut;
beforeEach(() => {
  localStorage.clear();
  store = configureStore({ reducer: { auth } });
  store.dispatch(loginSuccess({ user: { id: 'u1' }, token: 'old', role: 'client' }));
  const wrapper = ({ children }) => <Provider store={store}><LanguageProvider>{children}</LanguageProvider></Provider>;
  signOut = renderHook(() => useSignOut(), { wrapper }).result.current;
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

test('экран очищается сразу, сервер получает закрываемый вход', () => {
  const post = vi.spyOn(api, 'post').mockReturnValue(new Promise(() => {})); // сервер молчит
  signOut();
  expect(store.getState().auth.isAuthenticated).toBe(false);
  expect(localStorage.getItem('token')).toBeNull();
  expect(post).toHaveBeenCalledWith('/auth/logout', { devices: [] }, { headers: { Authorization: 'Bearer old' } });
});

test('нет связи: человек предупреждён, выход повторяется и не закрывает новый вход', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(toast, 'warn').mockReturnValue(1);
  const sent = [];
  api.defaults.adapter = async (config) => {
    sent.push(config.headers.Authorization);
    if (sent.length === 1) throw new Error('Network Error');
    return { data: {}, status: 200, headers: {}, config };
  };
  signOut();
  await vi.advanceTimersByTimeAsync(0);
  expect(warn).toHaveBeenCalledTimes(1);
  store.dispatch(loginSuccess({ user: { id: 'u1' }, token: 'new', role: 'client' }));
  await vi.advanceTimersByTimeAsync(60000);
  expect(sent).toEqual(['Bearer old', 'Bearer old']);
  expect(localStorage.getItem('token')).toBe('new');
});
