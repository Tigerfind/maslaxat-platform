import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { toast } from 'react-toastify';
import { LanguageProvider } from '../i18n';
import api from '../services/api';
import BookingModal from './BookingModal';

vi.mock('../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../services/clientService', () => ({ default: { promo: { validate: vi.fn() } } }));
vi.mock('./GlassKit/MenuTree', () => ({ useMenu: () => null }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const slot = (time) => ({ time, clientTime: time, clientDate: '2027-01-11' });
const lawyer = { id: 'l1', name: 'Иван Иванов', price: 200000, specializations: ['Семейное право'], consultationFormats: ['webrtc'], consultationDurations: [60] };
const store = () => configureStore({ reducer: { auth: () => ({ user: { role: 'client' } }), specializations: () => ({ specializations: [{ id: 's1', name: 'Семейное право', active: true }] }) } });

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  api.get.mockImplementation((url) => {
    if (url.endsWith('/available-slots')) return Promise.resolve({ data: { dates: [{ date: '2027-01-11', slots: [slot('10:00'), slot('15:00')] }, { date: '2027-01-12', slots: [slot('11:00')] }] } });
    return Promise.resolve({ data: {} });
  });
});

test('первый свободный день открыт сразу, а без согласия запись не уходит', async () => {
  render(<Provider store={store()}><LanguageProvider><MemoryRouter><BookingModal open onClose={() => {}} lawyer={lawyer} problemText="Как разделить квартиру" /></MemoryRouter></LanguageProvider></Provider>);
  expect(await screen.findByDisplayValue('Как разделить квартиру')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
  fireEvent.click(await screen.findByRole('button', { name: /^15:00/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
  const consent = await screen.findByRole('checkbox');
  expect(consent).not.toBeChecked();
  fireEvent.click(document.querySelector('.bk-go'));
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(api.post).not.toHaveBeenCalled();
});

test('случайно закрыл окно — набранный вопрос ждёт при новом открытии', async () => {
  const ui = (open) => <Provider store={store()}><LanguageProvider><MemoryRouter><BookingModal open={open} onClose={() => {}} lawyer={lawyer} /></MemoryRouter></LanguageProvider></Provider>;
  const { unmount } = render(ui(true));
  fireEvent.change(await screen.findByLabelText(/./, { selector: '#bk-ask-0' }), { target: { value: 'Сосед затопил квартиру' } });
  unmount();
  render(ui(true));
  expect(await screen.findByDisplayValue('Сосед затопил квартиру')).toBeVisible();
});

test('сбой загрузки времени — не «у юриста нет времени»: есть повтор', async () => {
  let down = true;
  const ok = api.get.getMockImplementation();
  api.get.mockImplementation((url) => (down && url.endsWith('/available-slots') ? Promise.reject(new Error('net')) : ok(url)));
  render(<Provider store={store()}><LanguageProvider><MemoryRouter><BookingModal open onClose={() => {}} lawyer={lawyer} problemText="Как разделить квартиру" /></MemoryRouter></LanguageProvider></Provider>);
  expect(await screen.findByDisplayValue('Как разделить квартиру')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Далее' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось загрузить свободное время');
  down = false;
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  expect(await screen.findByRole('button', { name: /^15:00/ })).toBeVisible();
});
