import React from 'react';
import { vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import translations from '../../i18n/translations';
import api from '../../services/api';
import OwnerPulse from './OwnerPulse';

vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));

const kpi = (over = {}) => ({
  days: 30,
  attention: { lawyers: { count: 2, oldest: new Date(Date.now() - 3 * 86400000).toISOString() }, support: { count: 0, oldest: null }, withdrawals: { count: 0 }, disputes: { count: 0 }, stale: { count: 0 }, refunds: { count: 0 } },
  funnel: { asked: 40, dossier: 12, booked: 5, paid: 3, matter: 1 },
  questions: 120,
  response: { count: 5, medianMinutes: 95 },
  subscriptions: [{ source: 'admin', plan: 'pro', count: 2 }],
  ...over,
});
const show = () => {
  localStorage.setItem('language', 'ru');
  render(<LanguageProvider><MemoryRouter><OwnerPulse /></MemoryRouter></LanguageProvider>);
};

beforeEach(() => vi.clearAllMocks());

test('показывает только то, что ждёт, со ссылкой и возрастом; проценты только при базе от 10', async () => {
  api.get.mockResolvedValue({ data: kpi() });
  show();
  const row = await screen.findByRole('link', { name: /Анкеты юристов на проверке/ });
  expect(row.getAttribute('href')).toBe('/admin/lawyers');
  expect(row.textContent).toContain('3 дн.');
  expect(screen.queryByText(/Обращения без ответа/)).toBeNull();
  expect(screen.getByText('30%')).toBeTruthy(); // 12 из 40
  expect(screen.getByText('42%')).toBeTruthy(); // 5 из 12
  expect(screen.queryByText('60%')).toBeNull(); // 3 из 5 — база мала
  expect(screen.getByText(/Про выдан: 2/)).toBeTruthy();
});

test('ничего не ждёт — спокойная строка; период переключается', async () => {
  const empty = kpi();
  empty.attention.lawyers = { count: 0 };
  api.get.mockResolvedValue({ data: empty });
  show();
  expect(await screen.findByText(/Всё разобрано/)).toBeTruthy();
  fireEvent.click(screen.getByRole('tab', { name: '7 дней' }));
  expect(api.get).toHaveBeenLastCalledWith('/admin/dashboard/kpi', { params: { days: 7 } });
});

test('ключи сводки одинаковы на трёх языках', () => {
  const k = (o) => Object.keys(o).sort();
  expect(k(translations.adminKpi.uz)).toEqual(k(translations.adminKpi.ru));
  expect(k(translations.adminKpi.en)).toEqual(k(translations.adminKpi.ru));
});
