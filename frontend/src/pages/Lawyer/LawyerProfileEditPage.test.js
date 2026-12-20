import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { LanguageProvider } from '../../i18n';
import api from '../../services/api';
import LawyerProfileEditPage from './LawyerProfileEditPage';

vi.mock('../../services/api', () => ({ default: { get: vi.fn(), put: vi.fn() } }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock('../../components/Account/AccountPanel', () => ({ default: () => null, LogoutRow: () => null }));
vi.mock('../../components/Lawyer/VerificationDocuments', () => ({ default: () => null }));

test('профиль не загрузился — вместо пустой формы повтор, сохранить пустоту поверх настоящего нельзя', async () => {
  api.get.mockRejectedValueOnce({ response: { status: 500 } });
  api.get.mockResolvedValue({ data: { user: {}, profile: { description: 'Двенадцать лет веду семейные споры' } } });
  render(<Provider store={configureStore({ reducer: { auth: () => ({ user: { id: 1, role: 'lawyer' }, role: 'lawyer' }) } })}><LanguageProvider><MemoryRouter><LawyerProfileEditPage /></MemoryRouter></LanguageProvider></Provider>);
  const retry = await screen.findByRole('button', { name: /Повторить/ });
  expect(screen.queryByRole('textbox')).toBeNull();
  fireEvent.click(retry);
  expect(await screen.findByDisplayValue('Двенадцать лет веду семейные споры')).toBeInTheDocument();
});
