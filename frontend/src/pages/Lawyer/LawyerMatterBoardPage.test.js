import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { vi } from 'vitest';
import { LanguageProvider } from '../../i18n';
import matterService from '../../services/matterService';
import LawyerMatterBoardPage from './LawyerMatterBoardPage';

vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ title, children }) => <div><h1>{title}</h1>{children}</div> }));

const view = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <LanguageProvider>
      <MemoryRouter initialEntries={['/lawyer/matters/m1/board']}>
        <Routes><Route path="/lawyer/matters/:id/board" element={<LawyerMatterBoardPage />} /></Routes>
      </MemoryRouter>
    </LanguageProvider>
  </QueryClientProvider>,
);

test('пустая доска дела без материалов клиента: поле зовёт положить лист, он сохраняется', async () => {
  localStorage.setItem('language', 'ru');
  vi.spyOn(matterService, 'ownBoard').mockResolvedValue({ id: 'm1', title: 'Аренда склада', client: 'Дилноза', caseShared: false, board: {} });
  const saved = vi.spyOn(matterService, 'saveOwnBoard').mockImplementation(async (id, b) => ({ ...b, rev: 1, sheets: b.sheets.map((s) => ({ ...s, by: 'lawyer' })) }));
  view();
  fireEvent.click(await screen.findByRole('button', { name: /с чего началось дело/ }));
  const title = document.querySelector('.chain-draft input[type="text"], .chain-draft input:not([type])');
  fireEvent.change(title, { target: { value: 'Договор аренды' } });
  fireEvent.submit(document.querySelector('.chain-draft'));
  await waitFor(() => expect(saved).toHaveBeenCalled());
  expect(saved.mock.calls[0][0]).toBe('m1');
  expect(saved.mock.calls[0][1]).toMatchObject({ rev: 0, sheets: [expect.objectContaining({ title: 'Договор аренды' })] });
  expect(screen.queryByText(/Клиент открыл материалы/)).toBeNull();
});

test('клиент открыл материалы: «Взять её листы» кладёт их на доску юриста, elex и PDF появляются с листами', async () => {
  localStorage.setItem('language', 'ru');
  vi.spyOn(matterService, 'ownBoard').mockResolvedValue({ id: 'm1', title: 'Аренда склада', client: 'Дилноза', caseShared: true, board: {} });
  const taken = vi.spyOn(matterService, 'importClientBoard').mockResolvedValue({ added: 1, board: { rev: 1, sheets: [{ id: 'uke1', kind: 'event', title: 'Договор аренды', by: 'lawyer' }], links: [], marks: [] } });
  view();
  expect(screen.queryByText(/Спросить по делу/)).toBeNull();
  fireEvent.click(await screen.findByRole('button', { name: 'Взять её листы на мою доску' }));
  await waitFor(() => expect(taken).toHaveBeenCalledWith('m1'));
  expect((await screen.findAllByText(/аренды/)).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/Спросить по делу/).length).toBeGreaterThan(0);
});
