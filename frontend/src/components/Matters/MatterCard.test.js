import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { LanguageProvider } from '../../i18n';
import matterService from '../../services/matterService';
import MatterCard from './MatterCard';

vi.mock('../../services/matterService', () => ({ default: { act: vi.fn().mockResolvedValue({}) } }));

const matter = (over) => ({
  id: 'm1', title: 'Взыскание зарплаты', scope: '', rate: 200000, hoursFrom: 2, hoursTo: 4, status: 'active', requestedHoursTo: null, running: null,
  minutes: 0, unbilledMinutes: 0, entries: [], invoices: [], lawyer: { name: 'Юрист' }, client: { name: 'Клиент' }, ...over,
});
const show = (over, role) => render(<LanguageProvider><QueryClientProvider client={new QueryClient()}><MemoryRouter><MatterCard matter={matter(over)} role={role} /></MemoryRouter></QueryClientProvider></LanguageProvider>);

test('клиент видит цену и потолок до согласия', async () => {
  show({ status: 'offered' }, 'client');
  expect(screen.getByText('400 000–800 000 сум')).toBeVisible();
  expect(screen.getByText(/Больше 4 ч юрист не сможет выставить без вашего согласия/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Согласиться' }));
  await waitFor(() => expect(matterService.act).toHaveBeenCalledWith('m1', 'accept', undefined));
});

test('юрист останавливает таймер с пояснением и может только уменьшить минуты', async () => {
  show({ running: { id: 'e1', startedAt: new Date(Date.now() - 29.5 * 60000).toISOString() } }, 'lawyer');
  fireEvent.click(screen.getByRole('button', { name: /Остановить 0:29:/ }));
  expect(screen.getByLabelText('Минут')).toHaveValue(30);
  expect(screen.getByLabelText('Минут')).toHaveAttribute('max', '30');
  fireEvent.change(screen.getByLabelText('Что сделано'), { target: { value: 'Изучил договор' } });
  fireEvent.change(screen.getByLabelText('Минут'), { target: { value: '20' } });
  fireEvent.click(screen.getByRole('button', { name: 'Записать' }));
  await waitFor(() => expect(matterService.act).toHaveBeenCalledWith('m1', 'stop', { minutes: 20, note: 'Изучил договор' }));
});

test('итог закрытого дела записывает юрист, клиент его только видит', async () => {
  const { unmount } = show({ status: 'closed', acceptedAt: '2026-12-01' }, 'lawyer');
  fireEvent.change(screen.getByLabelText('Чем закончилось дело'), { target: { value: 'settled' } });
  fireEvent.click(screen.getByRole('button', { name: 'Записать итог' }));
  await waitFor(() => expect(matterService.act).toHaveBeenCalledWith('m1', 'outcome', { outcome: 'settled', note: '' }));
  unmount();
  show({ status: 'closed', outcome: 'won', outcomeNote: 'Суд взыскал долг' }, 'client');
  expect(screen.getByText('Выиграно')).toBeVisible();
  expect(screen.getByText('Суд взыскал долг')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Изменить' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Не согласен' }));
  await waitFor(() => expect(matterService.act).toHaveBeenCalledWith('m1', 'outcome/answer', { agree: false }));
});
