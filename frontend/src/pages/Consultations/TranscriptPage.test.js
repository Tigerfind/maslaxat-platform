import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from 'react-query';
import { LanguageProvider } from '../../i18n';
import { transcriptApi } from '../../components/Call/callRecord';
import TranscriptPage from './TranscriptPage';

vi.mock('../../components/Call/callRecord', () => ({ transcriptApi: { get: vi.fn() } }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => <main>{children}</main> }));

const show = () => render(
  <Provider store={configureStore({ reducer: { auth: () => ({ role: 'client' }) } })}><QueryClientProvider client={new QueryClient()}><LanguageProvider>
    <MemoryRouter initialEntries={['/c/1']}><Routes><Route path="/c/:consultationId" element={<TranscriptPage />} /></Routes></MemoryRouter>
  </LanguageProvider></QueryClientProvider></Provider>,
);

test('сбой сервера — «повторить», а «такого разговора нет» только когда его правда нет', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  transcriptApi.get.mockRejectedValue({ response: { status: 500 } });
  const { unmount } = show();
  const retry = await screen.findByRole('button', { name: /Повторить/ });
  expect(screen.queryByText(/Такого разговора нет/)).toBeNull();
  transcriptApi.get.mockRejectedValue({ response: { status: 404 } });
  fireEvent.click(retry);
  expect(await screen.findByText(/Такого разговора нет/)).toBeVisible();
  unmount();
});
