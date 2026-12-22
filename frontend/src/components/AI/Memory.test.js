import React from 'react';
import { vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { QueryClient, QueryClientProvider } from 'react-query';
import { configureStore } from '@reduxjs/toolkit';
import auth from '../../store/slices/authSlice';
import { LanguageProvider } from '../../i18n';
import clientService from '../../services/clientService';
import { MemoryList, MemoryOffer, Remembered } from './Memory';

const show = (node, user = { id: 1, aiMemory: null }, role = 'client') => render(
  <Provider store={configureStore({ reducer: { auth }, preloadedState: { auth: { isAuthenticated: true, role, user } } })}><QueryClientProvider client={new QueryClient()}><LanguageProvider><MemoryRouter>{node}</MemoryRouter></LanguageProvider></QueryClientProvider></Provider>);
const FACT = { id: 'a', kind: 'fact', text: 'ИП в Самарканде', conversation: { id: 'c', title: 'Аренда' } };
beforeEach(() => { localStorage.setItem('language', 'ru'); localStorage.setItem('language-chosen', '1'); });
afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

test('предложение: один раз и только клиенту; отказ тоже запоминается', async () => {
  const turn = vi.spyOn(clientService.memory, 'turn').mockResolvedValue({ on: false, facts: [] });
  expect(show(<MemoryOffer />, { id: 1, aiMemory: null }, 'lawyer').container.textContent).toBe('');
  expect(show(<MemoryOffer />, { id: 1, aiMemory: false }).container.textContent).toBe('');
  const { container } = show(<MemoryOffer />);
  fireEvent.click(screen.getByRole('button', { name: 'Не надо' }));
  await waitFor(() => expect(container.textContent).toBe(''));
  expect(turn.mock.calls[0][0]).toBe(false);
});

test('«Не надо» под ответом: стёрто на сервере — строка сменилась; не вышло — строка осталась', async () => {
  const forget = vi.spyOn(clientService.memory, 'forget').mockRejectedValueOnce(new Error('сеть')).mockResolvedValueOnce({});
  show(<Remembered items={[FACT]} />);
  const no = screen.getByRole('button', { name: /Не надо/ });
  fireEvent.click(no);
  await act(async () => { await new Promise((r) => { setTimeout(r, 50); }); });
  expect(no).toBeEnabled();
  expect(screen.getByText('ИП в Самарканде')).toBeTruthy();
  fireEvent.click(no);
  expect(await screen.findByText('Стёр')).toBeTruthy();
  expect(forget).toHaveBeenCalledTimes(2);
});

test('настройки: видно, из какой беседы; выключение с фактами переспрашивает', async () => {
  vi.spyOn(clientService.memory, 'get').mockResolvedValue({ on: true, facts: [FACT] });
  const turn = vi.spyOn(clientService.memory, 'turn').mockResolvedValue({ on: false, facts: [] });
  show(<MemoryList toggle={({ on, onClick }) => <button type="button" aria-pressed={on} onClick={onClick}>память</button>} />, { id: 1, aiMemory: true });
  expect((await screen.findByRole('link', { name: '«Аренда»' }))).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'память' }));
  expect(turn).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Выключить и стереть' }));
  await waitFor(() => expect(screen.queryByText('ИП в Самарканде')).toBeNull());
});
