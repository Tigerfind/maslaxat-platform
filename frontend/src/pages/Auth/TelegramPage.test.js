import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import api from '../../services/api';
import TelegramPage from './TelegramPage';

const m = vi.hoisted(() => ({ auth: { isAuthenticated: false, role: null }, dispatch: vi.fn() }));
vi.mock('react-redux', () => ({ useDispatch: () => m.dispatch, useSelector: (f) => f({ auth: m.auth }) }));
vi.mock('../../services/api', () => ({ default: { post: vi.fn(), get: vi.fn(), patch: vi.fn(() => Promise.resolve()) } }));
vi.mock('../../utils/telegram', () => ({ initData: () => 'signed', telegramReady: () => Promise.resolve() }));

const Where = () => { const l = useLocation(); return <p data-testid="at" data-ask={l.state?.autoSend || ''}>{l.pathname + l.search + l.hash}</p>; };
const open = async (path) => {
  render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/tg" element={<TelegramPage />} /><Route path="*" element={<Where />} /></Routes></MemoryRouter>);
  await waitFor(() => expect(screen.getByTestId('at')).toBeTruthy());
  return screen.getByTestId('at').textContent;
};
beforeEach(() => { m.auth = { isAuthenticated: false, role: null }; m.dispatch.mockClear(); });

test('знакомый человек попадает сразу к своему уведомлению', async () => {
  api.post.mockResolvedValue({ data: { token: 't', role: 'client', user: {} } });
  api.get.mockResolvedValue({ data: { notifications: [{ id: 'n1', type: 'case_deadline', metadata: { clientCaseId: 'c1' }, isRead: false }] } });
  expect(await open('/tg?n=n1')).toBe('/cases/c1');
  expect(m.dispatch).toHaveBeenCalledTimes(1);
  expect(api.patch).toHaveBeenCalledWith('/notifications/n1/read');
});

test('вопрос, написанный боту, открывает elex уже с ним', async () => {
  api.post.mockResolvedValue({ data: { token: 't', role: 'client', user: {} } });
  api.get.mockResolvedValue({ data: { text: 'Арендодатель не возвращает залог' } });
  expect(await open('/tg?ask=abcdefghijkl')).toBe('/ai-chat');
  expect(api.get).toHaveBeenCalledWith('/telegram/ask/abcdefghijkl');
  expect(screen.getByTestId('at').dataset.ask).toBe('Арендодатель не возвращает залог');
});

test('новый юрист идёт на вход юриста', async () => {
  api.post.mockResolvedValue({ data: { needLegal: true } });
  expect(await open('/tg?role=lawyer')).toBe('/login?role=lawyer');
});

test('нет связи: прежний вход сохраняется', async () => {
  m.auth = { isAuthenticated: true, role: 'client' };
  api.post.mockRejectedValue(new Error('net'));
  expect(await open('/tg')).toBe('/start');
});

test('/settings бота открывает настройки', async () => {
  api.post.mockResolvedValue({ data: { token: 't', role: 'client', user: {} } });
  expect(await open('/tg?open=settings')).toBe('/settings');
});

test.each([['/tg?to=/ai-chat', '/ai-chat'], ['/tg?to=/cases/11111111-2222-3333-4444-555555555555', '/cases/11111111-2222-3333-4444-555555555555'], ['/tg?to=/documents', '/documents'], ['/tg?to=%2Fcases%2F11111111-2222-3333-4444-555555555555%23documents', '/cases/11111111-2222-3333-4444-555555555555#documents'], ['/tg?to=%2Fcases%2F11111111-2222-3333-4444-555555555555%23x', '/start'], ['/tg?to=//evil.test', '/start'], ['/tg?to=/admin/users', '/start']])('кнопка бота %s ведёт только на свои страницы', async (url, where) => {
  api.post.mockResolvedValue({ data: { token: 't', role: 'client', user: {} } });
  expect(await open(url)).toBe(where);
});
