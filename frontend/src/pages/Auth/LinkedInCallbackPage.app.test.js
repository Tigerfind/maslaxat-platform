import React from 'react';
import { vi } from 'vitest';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import api from '../../services/api';
import { LanguageProvider } from '../../i18n';
import LinkedInCallbackPage from './LinkedInCallbackPage';

vi.mock('../../services/api', () => ({ default: { post: vi.fn(() => new Promise(() => {})) } }));

const page = () => render(
  <Provider store={configureStore({ reducer: { auth: () => ({}) } })}>
    <LanguageProvider><MemoryRouter><LinkedInCallbackPage /></MemoryRouter></LanguageProvider>
  </Provider>,
);

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); delete window.Capacitor; });

test('браузер телефона с отметкой «начато в приложении» отдаёт ответ LinkedIn приложению и сам не входит', () => {
  const replace = vi.fn();
  vi.spyOn(window, 'location', 'get').mockReturnValue({ ...window.location, hash: '#ticket=t1&mode=register', replace });
  localStorage.setItem('linkedin-from-app', String(Date.now()));
  page();
  expect(replace).toHaveBeenCalledWith('emaslaxat://oauth/linkedin#ticket=t1&mode=register');
  expect(localStorage.getItem('linkedin-from-app')).toBeNull();
  expect(api.post).not.toHaveBeenCalled();
});

test('без отметки (обычный сайт) или со старой отметкой — вход как раньше', () => {
  localStorage.setItem('linkedin-from-app', String(Date.now() - 60 * 60e3));
  window.history.replaceState(null, '', '/oauth/linkedin#ticket=t2&mode=register');
  page();
  expect(api.post).toHaveBeenCalledWith('/auth/linkedin/complete', expect.objectContaining({ ticket: 't2' }));
});
