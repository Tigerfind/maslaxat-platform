import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi } from 'vitest';
import { toast } from 'react-toastify';
import api from '../../services/api';
import LinkedInConnectionSection from './LinkedInConnectionSection';

const m = vi.hoisted(() => ({ role: 'lawyer' }));
vi.mock('react-redux', async (real) => ({ ...(await real()), useSelector: (f) => f({ auth: { role: m.role } }) }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../i18n', async (real) => ({ ...(await real()), useTranslation: () => ({ t: (k, v) => (v?.email ? `${k}:${v.email}` : k) }) }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const Where = () => <i data-testid="where">{useLocation().search}</i>;
const show = (url = '/settings') => render(
  <MemoryRouter initialEntries={[url]}><Routes><Route path="/settings" element={<><LinkedInConnectionSection /><Where /></>} /></Routes></MemoryRouter>,
);
beforeEach(() => { vi.clearAllMocks(); m.role = 'lawyer'; localStorage.clear(); });

test('не привязан: кнопка кладёт binding и уходит на LinkedIn', async () => {
  api.get.mockResolvedValue({ data: { enabled: true, connected: false, account: null } });
  api.post.mockResolvedValue({ data: { authorizationUrl: 'https://www.linkedin.com/oauth/x', binding: 'b1' } });
  const assign = vi.fn();
  Object.defineProperty(window, 'location', { value: { ...window.location, assign }, writable: true });
  show();
  fireEvent.click(await screen.findByText('linkedinLink.link'));
  await waitFor(() => expect(assign).toHaveBeenCalledWith('https://www.linkedin.com/oauth/x'));
  expect(api.post).toHaveBeenCalledWith('/auth/linkedin/link/start');
  expect(localStorage.getItem('linkedin-binding')).toBe('b1');
});

test('привязан: почта вместо кнопки; выключен у платформы — «временно недоступен»', async () => {
  api.get.mockResolvedValueOnce({ data: { enabled: true, connected: true, account: { providerEmail: 'a@b.uz' } } });
  const { unmount } = show();
  expect(await screen.findByText('linkedinLink.linkedAs:a@b.uz')).toBeTruthy();
  expect(screen.queryByText('linkedinLink.link')).toBeNull();
  unmount();
  api.get.mockResolvedValueOnce({ data: { enabled: false, connected: false, account: null } });
  show();
  expect(await screen.findByText('linkedinLink.off')).toBeTruthy();
});

test('возврат ?linkedin=connected: тост один раз и чистый адрес; клиенту блока нет', async () => {
  api.get.mockResolvedValue({ data: { enabled: true, connected: true, account: null } });
  show('/settings?linkedin=connected');
  await waitFor(() => expect(toast.success).toHaveBeenCalledWith('linkedinLink.done', { toastId: 'linkedin-linked' }));
  await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(''));
  expect(toast.success).toHaveBeenCalledTimes(1);
  m.role = 'client';
  const { container } = render(<MemoryRouter><LinkedInConnectionSection /></MemoryRouter>);
  expect(container.innerHTML).toBe('');
});
