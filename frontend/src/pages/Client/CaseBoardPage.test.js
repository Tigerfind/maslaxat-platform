import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { vi } from 'vitest';
import matterService from '../../services/matterService';
import CaseBoardPage from './CaseBoardPage';

vi.mock('react-redux', async (real) => ({ ...(await real()), useSelector: (pick) => pick({ auth: { user: { id: 'u1' }, role: 'client' } }) }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../../services/matterService', () => ({ default: { menu: vi.fn() } }));
vi.mock('../../i18n', async (real) => ({ ...(await real()), useTranslation: () => ({ t: (k) => k }) }));

const open = () => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/case-chain']}><Routes>
    <Route path="/case-chain" element={<CaseBoardPage />} />
    <Route path="/cases/:caseId/board" element={<p>board-of-case</p>} />
  </Routes></MemoryRouter></QueryClientProvider>,
);

test('Case chain без дел — пустая доска: положить документ и спросить elɘx', async () => {
  matterService.menu.mockResolvedValue({ cases: [], offers: [], meetings: [] });
  open();
  expect(await screen.findByText('cases.boardDrop')).toBeTruthy();
  expect(screen.getByText('cases.boardAiTitle')).toBeTruthy();
});

test('Case chain с делом — сразу доска последнего дела', async () => {
  matterService.menu.mockResolvedValue({ cases: [{ id: 'c1' }], offers: [], meetings: [] });
  open();
  expect(await screen.findByText('board-of-case')).toBeTruthy();
});
