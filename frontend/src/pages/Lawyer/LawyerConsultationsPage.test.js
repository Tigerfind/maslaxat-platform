import React from 'react';
import { vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from 'react-query';
import { toast } from 'react-toastify';
import { LanguageProvider } from '../../i18n';
import lawyerService from '../../services/lawyerService';
import { tellNews } from '../../utils/news';
import LawyerConsultationsPage from './LawyerConsultationsPage';

vi.mock('../../services/lawyerService', () => ({ default: { consultation: { getConsultationRequests: vi.fn() } } }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn() } }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const page = () => {
  const store = configureStore({ reducer: { auth: () => ({ user: { id: 'l', role: 'lawyer' }, role: 'lawyer' }), specializations: () => ({ specializations: [] }) } });
  render(<Provider store={store}><QueryClientProvider client={new QueryClient()}><LanguageProvider><MemoryRouter><LawyerConsultationsPage /></MemoryRouter></LanguageProvider></QueryClientProvider></Provider>);
};
const load = lawyerService.consultation.getConsultationRequests;

test('сбой сети виден, а уже показанные заявки не пропадают при фоновом обновлении', async () => {
  load.mockResolvedValueOnce([{ id: 'c1', status: 'pending', question: 'Сосед затопил', type: 'chat', createdAt: new Date().toISOString(), client: { id: 'k', name: 'Али Валиев' } }]);
  page();
  expect((await screen.findAllByText(/Али Валиев/)).length).toBeGreaterThan(0);
  load.mockRejectedValueOnce(new Error('сеть'));
  await act(async () => { tellNews(); });
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  expect(screen.getAllByText(/Али Валиев/).length).toBeGreaterThan(0);
});

test('не загрузилось с первого раза — говорим об этом', async () => {
  load.mockRejectedValueOnce(new Error('сеть'));
  page();
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
});
