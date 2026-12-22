import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import auth from '../../store/slices/authSlice';
import { LanguageProvider } from '../../i18n';
import api from '../../services/api';
import { tickAiConsent } from '../../utils/aiConsent';
import { AiConsentGate } from './AiConsent';

const open = (user) => render(
  <Provider store={configureStore({ reducer: { auth }, preloadedState: { auth: { isAuthenticated: true, role: 'client', user } } })}><LanguageProvider><MemoryRouter>
    <AiConsentGate><p>кабинет</p></AiConsentGate>
  </MemoryRouter></LanguageProvider></Provider>);
let put;
beforeEach(() => {
  localStorage.setItem('language', 'ru'); localStorage.setItem('language-chosen', '1');
  put = vi.spyOn(api, 'put').mockImplementation(async (url, { agree }) => ({ data: { aiConsent: agree } }));
  vi.spyOn(api, 'get').mockResolvedValue({ data: { user: { id: 1, aiConsent: null } } });
});
afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });

test('уже вошедший без ответа видит вопрос один раз; отказ тоже ответ и пускает дальше', async () => {
  open({ id: 1 });
  fireEvent.click(await screen.findByRole('button', { name: 'Продолжить без ИИ' }));
  expect(await screen.findByText('кабинет')).toBeTruthy();
  expect(put).toHaveBeenCalledWith('/users/ai-consent', { agree: false, version: '2026-12-22' });
});

test('отметил галочку при регистрации — ответ уходит сам, вопроса нет', async () => {
  tickAiConsent(true);
  open({ id: 1, aiConsent: null });
  expect(await screen.findByText('кабинет')).toBeTruthy();
  expect(put).toHaveBeenCalledTimes(1);
  expect(sessionStorage.length).toBe(0);
});

test('ответ не сохранился — человек остаётся на вопросе и может ответить снова', async () => {
  put.mockRejectedValue(new Error('нет сети'));
  open({ id: 1, aiConsent: null });
  fireEvent.click(await screen.findByRole('button', { name: 'Согласен, продолжить' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Согласен, продолжить' })).toBeEnabled());
  expect(screen.queryByText('кабинет')).toBeNull();
});
