import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { LanguageProvider } from '../../i18n';
import clientService from '../../services/clientService';
import CasesPage, { CASE_EDITABLE_STATUSES, CASE_STATUSES } from './CasesPage';

vi.mock('../../services/clientService', () => ({ default: { cabinet: { getCases: vi.fn(), createCase: vi.fn(), startCase: vi.fn(), archiveCase: vi.fn() }, aiChat: { getConversations: vi.fn() } } }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock('../../components/AILimitUpsell', () => ({ default: () => null }));
vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));

const store = { getState: () => ({ auth: { user: { id: 'u1' } } }), subscribe: () => () => {}, dispatch: () => {} };
const show = () => render(<Provider store={store}><LanguageProvider><QueryClientProvider client={new QueryClient()}><MemoryRouter><CasesPage /></MemoryRouter></QueryClientProvider></LanguageProvider></Provider>);

test('без дел сразу открыта форма, черновик с главной уже в ней и уходит на разбор', async () => {
  sessionStorage.setItem('caseDraft', 'Меня уволили без приказа и не заплатили');
  clientService.cabinet.getCases.mockResolvedValue({ cases: [], totalPages: 1 });
  clientService.cabinet.startCase.mockResolvedValue({ id: 'case-1' });
  show();
  expect(await screen.findByLabelText('Что случилось')).toHaveValue('Меня уволили без приказа и не заплатили');
  expect(sessionStorage.getItem('caseDraft')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Разобрать дело' }));
  await waitFor(() => expect(clientService.cabinet.startCase).toHaveBeenCalledWith('Меня уволили без приказа и не заплатили', []));
});

test('creates a folder without analysis and refreshes the list', async () => {
  clientService.cabinet.getCases.mockResolvedValue({ cases: [], totalPages: 1 });
  clientService.cabinet.createCase.mockResolvedValue({ id: 'case-1' });
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Создать папку без разбора' }));
  fireEvent.change(screen.getByLabelText(/Название дела/), { target: { value: 'Наследство' } });
  fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
  await waitFor(() => expect(clientService.cabinet.createCase).toHaveBeenCalledWith(expect.objectContaining({ title: 'Наследство', status: 'draft' })));
});

test('беседа с ИИ становится делом одним нажатием, беседа с готовым делом не предлагается', async () => {
  clientService.cabinet.getCases.mockResolvedValue({ cases: [], totalPages: 1 });
  clientService.cabinet.createCase.mockResolvedValue({ id: 'case-2' });
  clientService.aiChat.getConversations.mockResolvedValue([{ id: 'a', title: 'Не отдают залог. Что делать?' }, { id: 'b', title: 'Старый спор', clientCase: { id: 'x' } }]);
  show();
  fireEvent.click(await screen.findByRole('button', { name: /Не отдают залог/ }));
  expect(screen.queryByText('Старый спор')).toBeNull();
  await waitFor(() => expect(clientService.cabinet.createCase).toHaveBeenCalledWith({ title: 'Не отдают залог', conversationId: 'a', status: 'collecting_documents' }));
});

test('only exposes backend-supported case statuses', () => {
  expect(CASE_STATUSES).toEqual(['draft', 'collecting_documents', 'lawyer_review', 'consultation_scheduled', 'in_progress', 'waiting_for_client', 'waiting_for_lawyer', 'resolved', 'closed', 'archived']);
  expect(CASE_STATUSES).not.toContain('active');
  expect(CASE_STATUSES).not.toContain('on_hold');
  expect(CASE_EDITABLE_STATUSES).not.toContain('archived');
});
