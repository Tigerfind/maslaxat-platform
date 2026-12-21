import React from 'react';
import { vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from 'react-query';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import CalcPage from './CalcPage';

vi.mock('../../services/api', () => ({ default: { get: vi.fn((url) => Promise.resolve({ data: url === '/laws/brv' ? { brv: 412000 } : {} })) } }));
vi.mock('../../services/clientService', () => ({ default: {
  cabinet: { getCases: vi.fn().mockResolvedValue({ cases: [] }) },
  documents: { getDocuments: vi.fn().mockResolvedValue({ total: 9, documents: [{ name: 'Договор аренды.pdf' }] }) },
} }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ title, children }) => <main><h1>{title}</h1>{children}</main> }));

const renderHub = () => render(
  <Provider store={configureStore({ reducer: { auth: () => ({ isAuthenticated: true }) } })}>
    <QueryClientProvider client={new QueryClient()}><LanguageProvider><MemoryRouter><CalcPage /></MemoryRouter></LanguageProvider></QueryClientProvider>
  </Provider>,
);

test('хаб: госпошлина пересчитывается на лету при вводе суммы, ниже переходы к инструментам', async () => {
  renderHub();
  expect(screen.getByRole('heading', { name: 'Инструменты' })).toBeVisible();
  const price = await screen.findByLabelText('Цена иска, сум');
  fireEvent.change(price, { target: { value: '50000000' } });
  expect(price.value.replace(/\s/g, '')).toBe('50000000');
  expect(price.value).not.toBe('50000000'); // с пробелами по разрядам
  expect(screen.getByText(/^2\s000\s000/)).toBeVisible();
  fireEvent.change(price, { target: { value: '1000000' } });
  expect(screen.getByText(/^412\s000/)).toBeVisible(); // меньше 1 БРВ — берётся БРВ
  expect(screen.getByRole('link', { name: /Составить документ/ })).toHaveAttribute('href', '/draft');
  expect(screen.getByRole('link', { name: /Сравнить две версии/ })).toHaveAttribute('href', '/compare');
  expect(await screen.findByText('Все файлы по делам: 9 · последний «Договор аренды.pdf»')).toBeVisible();
});
