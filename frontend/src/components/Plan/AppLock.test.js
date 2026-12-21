import React from 'react';
import { vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import authReducer from '../../store/slices/authSlice';
import { LanguageProvider } from '../../i18n';
import AppLock, { setLock } from './AppLock';

test('замок в приложении: закрыт при запуске, пока телефон не узнал владельца', async () => {
  const unlock = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValue({ ok: true });
  window.Capacitor = { isNativePlatform: () => true, Plugins: { AppLook: { unlock }, App: { addListener: () => ({ remove() {} }) } } };
  setLock(true);
  const store = configureStore({ reducer: { auth: authReducer } });
  render(<Provider store={store}><LanguageProvider><AppLock /></LanguageProvider></Provider>);
  expect(screen.getByRole('dialog')).toBeTruthy();
  await waitFor(() => expect(unlock).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('dialog')).toBeTruthy(); // не узнал — остаётся закрытым
  fireEvent.click(screen.getByRole('button', { name: 'Открыть' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  delete window.Capacitor; setLock(false);
});
