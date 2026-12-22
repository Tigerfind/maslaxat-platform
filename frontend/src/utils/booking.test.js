import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { vi } from 'vitest';
import { LanguageProvider } from '../i18n';
import api from '../services/api';
import ConsultationCard from '../components/Consultations/ConsultationCard';
import LawyerRow from '../pages/Lawyers/LawyerRow';

vi.mock('../services/api', () => ({ default: { get: vi.fn() } }));

const wrap = (node) => render(<QueryClientProvider client={new QueryClient()}><LanguageProvider><MemoryRouter>{node}</MemoryRouter></LanguageProvider></QueryClientProvider>);

// Сервер закрыл запись (Click не подключён): в приложении не остаётся кнопок, ведущих к оплате
test('booking:false — у брони ждущей оплаты нет «Оплатить», у юриста в каталоге нет «Выбрать время»', async () => {
  api.get.mockResolvedValue({ data: { booking: false } });
  wrap(<ConsultationCard consultation={{ id: 'c1', status: 'payment_pending', lawyerId: 'l1', price: 100000, type: 'chat', paymentExpiresAt: new Date(Date.now() + 3600000).toISOString(), scheduledStartAt: new Date(Date.now() + 86400000).toISOString(), createdAt: new Date().toISOString() }} showTimeline={false} onAction={vi.fn()} />);
  await waitFor(() => expect(api.get).toHaveBeenCalledWith('/system/capabilities'));
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByRole('button', { name: /оплат/i })).toBeNull();
  wrap(<LawyerRow lawyer={{ id: 'l1', name: 'Тест Юрист', isAvailable: true, price: 100000, specializations: [] }} favReady fav={false} favPending={false} onFav={vi.fn()} onOpen={vi.fn()} />);
  expect(screen.queryByRole('button', { name: /время|недоступ/i })).toBeNull();
});
