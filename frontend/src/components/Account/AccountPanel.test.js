import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import api from '../../services/api';
import { LanguageProvider } from '../../i18n';
import AccountPanel from './AccountPanel';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
const show = (role) => render(<Provider store={configureStore({ reducer: { auth: () => ({}) } })}><LanguageProvider><MemoryRouter><AccountPanel role={role} id="l1" /></MemoryRouter></LanguageProvider></Provider>);
const free = { plan: 'free', aiLimit: 3, aiUsedToday: 1, consultationsPerMonth: 0, consultationsLeft: 0 };

test('бесплатная подписка показывает остаток вопросов, а не потраченное', async () => {
  api.get.mockResolvedValue({ data: free });
  const { container } = show('client');
  expect(await screen.findByText('осталось 2 из 3')).toBeVisible();
  expect(container.querySelectorAll('.acc-left [data-on]')).toHaveLength(2);
});

test('не загрузилось — можно повторить', async () => {
  api.get.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ data: { ...free, plan: 'pro', aiLimit: null, consultationsPerMonth: 3, consultationsLeft: 3 } });
  show('client');
  fireEvent.click(await screen.findByRole('button', { name: /повторить/ }));
  expect(await screen.findByText('без ограничений')).toBeVisible();
  expect(screen.getByText('осталось 3 из 3')).toBeVisible();
});

test('юристу не предлагают консультации с юристом', async () => {
  api.get.mockResolvedValue({ data: free });
  show('lawyer');
  fireEvent.click(await screen.findByRole('button', { name: /Бесплатная/ }));
  expect(await screen.findAllByRole('radio')).toHaveLength(1);
  expect(screen.queryByText(/консультац/i)).not.toBeInTheDocument();
});

test('с самого полного плана некуда переходить: остаток не сгорит', async () => {
  api.get.mockResolvedValue({ data: { ...free, plan: 'pro', aiLimit: null } });
  show('client');
  expect(await screen.findByRole('button', { name: /Про/ })).toBeDisabled();
  expect(screen.queryByText('Сменить')).not.toBeInTheDocument();
});
