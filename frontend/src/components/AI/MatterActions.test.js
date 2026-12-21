import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import api from '../../services/api';
import MatterActions, { sheetOf, plain } from './MatterActions';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock('../../i18n', async (real) => ({ ...(await real()), useTranslation: () => ({ t: (k) => k }) }));
vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));

const ANSWER = '**Срок:** 3 месяца.\n\n- ГК ст. 150\n- [ТК ст. 560](x)';
const Chat = () => <p>chat:{useLocation().state?.draft}</p>;
const show = (chatId) => render(<MemoryRouter><Routes>
  <Route path="/" element={<MatterActions matter={{ id: 'm1' }} question="Срок давности?" answer={ANSWER} chatId={chatId} />} />
  <Route path="/consultations/chat/:id" element={<Chat />} />
</Routes></MemoryRouter>);
beforeEach(() => vi.clearAllMocks());

test('лист: заголовок — вопрос, текст без разметки, строки на месте; тот же ответ — тот же id', () => {
  const s = sheetOf('Срок давности?\n\n📎 файл.pdf', ANSWER);
  expect(s).toMatchObject({ kind: 'event', title: 'Срок давности?', text: 'Срок: 3 месяца.\n\n- ГК ст. 150\n- ТК ст. 560' });
  expect(sheetOf('другой вопрос', ANSWER).id).toBe(s.id);
  expect(sheetOf('', 'x'.repeat(1500)).text).toHaveLength(1000);
  expect(plain('# Итог\n> цитата')).toBe('Итог\nцитата');
});

test('«На доску дела»: дописывает лист к доске по rev, на 409 перечитывает; «Убрать» снимает', async () => {
  api.get.mockResolvedValueOnce({ data: { board: { rev: 3, sheets: [{ id: 'ua', title: 'A' }], links: [] } } })
    .mockResolvedValueOnce({ data: { board: { rev: 4, sheets: [{ id: 'ua', title: 'A' }, { id: 'ub', title: 'B' }], links: [{ from: 'ua', to: 'ub' }] } } });
  api.put.mockRejectedValueOnce({ response: { status: 409 } }).mockResolvedValue({ data: {} });
  show();
  fireEvent.click(screen.getByText('ai.toBoard'));
  expect(await screen.findByText('ai.onBoard')).toBeTruthy();
  const body = api.put.mock.calls[1][1];
  expect(body.rev).toBe(4);
  expect(body.sheets.map((s) => s.id)).toEqual(['ua', 'ub', sheetOf('Срок давности?', ANSWER).id]);
  expect(body.links).toEqual([{ from: 'ua', to: 'ub' }]);

  api.get.mockResolvedValueOnce({ data: { board: { rev: 5, sheets: body.sheets, links: body.links } } });
  fireEvent.click(screen.getByText('ai.offBoard'));
  await waitFor(() => expect(screen.getByText('ai.toBoard')).toBeTruthy());
  expect(api.put.mock.calls[2][1].sheets.map((s) => s.id)).toEqual(['ua', 'ub']);
});

test('«Клиенту»: переписка с ответом черновиком; без переписки кнопки нет', () => {
  const { unmount } = show();
  expect(screen.queryByText('ai.toClient')).toBeNull();
  unmount();
  show('c9');
  fireEvent.click(screen.getByText('ai.toClient'));
  expect(screen.getByText(/^chat:Срок: 3 месяца\./)).toBeTruthy();
});
