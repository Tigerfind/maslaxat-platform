import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { toast } from 'react-toastify';
import GlobalCallListener from './GlobalCallListener';

const m = vi.hoisted(() => ({ on: {}, navigate: vi.fn(), ack: vi.fn(), rings: false }));
vi.mock('socket.io-client', () => ({ default: () => ({ on: (e, fn) => { m.on[e] = fn; }, emit: vi.fn(), disconnect: vi.fn(), timeout: () => ({ emitWithAck: m.ack }) }) }));
vi.mock('react-redux', () => ({ useSelector: (f) => f({ auth: { isAuthenticated: true, token: 't' } }) }));
vi.mock('react-router-dom', () => ({ useNavigate: () => m.navigate, useLocation: () => ({ pathname: '/profile' }) }));
vi.mock('react-toastify', () => ({ toast: { info: vi.fn() } }));
vi.mock('../../i18n', () => ({ useTranslation: () => ({ t: (k) => k, language: 'ru' }) }));
vi.mock('../../utils/ring', () => ({ createRing: () => ({ start: async () => true, stop: () => {} }) }));
vi.mock('../../utils/phone', () => ({ startPhone: () => () => {}, leavePhone: () => {}, finishPhoneCall: async () => {}, thisPhone: () => undefined, phoneRings: () => m.rings }));

const ring = () => act(() => m.on['incoming-call']({ consultationId: 'c1', callerName: 'Иван' }));
beforeEach(() => { vi.clearAllMocks(); m.rings = false; });
afterEach(() => vi.restoreAllMocks());

test('звонок успели снять — в пустую комнату не ведём; живой — ведём; сервер молчит — тоже ведём', async () => {
  render(<GlobalCallListener />);
  m.ack.mockResolvedValueOnce({ ok: false });
  ring(); fireEvent.click(screen.getByText('call.accept'));
  await waitFor(() => expect(toast.info).toHaveBeenCalledWith('call.over'));
  expect(m.navigate).not.toHaveBeenCalled();
  for (const answer of [async () => ({ ok: true }), async () => { throw new Error('timeout'); }]) {
    m.ack.mockImplementationOnce(answer); m.navigate.mockClear();
    ring(); fireEvent.click(screen.getByText('call.accept'));
    await waitFor(() => expect(m.navigate).toHaveBeenCalledWith('/consultations/video/c1', { state: { answered: true } })); // eslint-disable-line no-await-in-loop
  }
});

test('Android свёрнут и сам умеет звонить — окно страницы не поднимается', () => {
  render(<GlobalCallListener />);
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  m.rings = true; ring();
  expect(screen.queryByText('call.accept')).toBeNull();
  m.rings = false; ring(); // телефон звонить не умеет: звонит страница
  expect(screen.getByText('call.accept')).toBeTruthy();
});
