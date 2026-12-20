import React from 'react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import StartPage from './StartPage';
import clientService from '../../services/clientService';
import { pendingGuest, saveGuest } from '../../utils/guestAsk';

const Where = () => { const { pathname, state } = useLocation(); return <p>{pathname} {state?.conversationId}</p>; };
const open = () => render(<MemoryRouter initialEntries={['/start']}><Routes><Route path="/start" element={<StartPage />} /><Route path="*" element={<Where />} /></Routes></MemoryRouter>);
const claim = 'b'.repeat(48);

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => vi.restoreAllMocks());

test('разбор до входа становится беседой и делом один раз', async () => {
  saveGuest({ question: 'Уволили без приказа', claim });
  const take = vi.spyOn(clientService.aiChat, 'claimGuest').mockResolvedValue({ conversationId: 'c1' });
  const made = vi.spyOn(clientService.cabinet, 'createCase').mockRejectedValue(new Error('дело не создалось'));
  open();
  expect(await screen.findByText('/ai-chat c1')).toBeTruthy();
  expect(take).toHaveBeenCalledTimes(1);
  expect(made.mock.calls[0][0]).toMatchObject({ title: 'Уволили без приказа', conversationId: 'c1' });
  expect(pendingGuest()).toBeNull();
});

test('ключ истёк — вопрос ложится в форму дела; сбой сети — ключ ждёт следующего входа', async () => {
  saveGuest({ question: 'Уволили без приказа', claim });
  const take = vi.spyOn(clientService.aiChat, 'claimGuest').mockRejectedValue({ response: { status: 503 } });
  const first = open();
  expect(await screen.findByText('/ai-chat')).toBeTruthy();
  expect(pendingGuest().claim).toBe(claim);
  first.unmount();
  take.mockRejectedValue({ response: { status: 404 } });
  open();
  expect(await screen.findByText('/cases')).toBeTruthy();
  expect(sessionStorage.getItem('caseDraft')).toBe('Уволили без приказа');
});
