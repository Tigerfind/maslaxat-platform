import React from 'react';
import { vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import translations from '../../i18n/translations';
import adminService from '../../services/adminService';
import clientService from '../../services/clientService';
import { givesText, sentence } from './AdminPromosPage';
import PromoLinkPage from '../Promo/PromoLinkPage';
import { readPromo, savePromo, dropPromo } from '../../utils/pendingPromo';

vi.mock('../../services/adminService', () => ({ default: { promos: {} } }));
vi.mock('../../services/clientService', () => ({ default: { subscription: { redeem: vi.fn() } } }));
vi.mock('../../components/Auth/AuthSide', () => ({ default: () => null }));
vi.mock('../../components/LanguageSwitcher', () => ({ default: () => null }));

const ru = (key, vars = {}) => {
  const [block, k] = key.split('.');
  return String(translations[block].ru[k]).replace(/\{\{(\w+)\}\}/g, (_, v) => vars[v]);
};
const fmt = () => '31 января 2027 г.';

beforeEach(() => { vi.clearAllMocks(); localStorage.clear(); localStorage.setItem('language', 'ru'); });

test('одна фраза говорит, что получит человек и на каких условиях — для каждого вида', () => {
  expect(sentence(ru, { kind: 'plan', plan: 'pro', planDays: '', usageLimit: '10', onePerUser: true, audience: 'all' }, fmt))
    .toBe('Человек получит: Про без срока. Код сработает 10 раз, по одному разу на человека, для клиентов и юристов, без срока.');
  expect(sentence(ru, { kind: 'ai', aiCredits: 5, usageLimit: '', onePerUser: true, audience: 'lawyer', expiresAt: '2027-01-31' }, fmt))
    .toBe('Человек получит: +5 вопросов elex. Код сработает сколько угодно раз, по одному разу на человека, только для юристов, до 31 января 2027 г.');
  expect(givesText(ru, { kind: 'discount', discountPercent: 15, minAmount: 100000 }).replace(/\s/g, ' ')).toBe('скидка 15% на запись к юристу, при цене от 100 000 сум');
  expect(givesText(ru, { kind: 'plan', plan: 'basic', planDays: 30 })).toBe('Базовый на 30 дн.');
});

test('у новых переводов одинаковые ключи на трёх языках', () => {
  ['promoKit', 'promoLink'].forEach((b) => {
    const keys = (l) => Object.keys(translations[b][l]).sort();
    expect(keys('uz')).toEqual(keys('ru'));
    expect(keys('en')).toEqual(keys('ru'));
  });
});

const store = (auth) => configureStore({ reducer: { auth: () => auth } });
const openLink = (auth) => render(
  <Provider store={store(auth)}><LanguageProvider><MemoryRouter initialEntries={['/promo/abcd-efgh']}>
    <Routes><Route path="/promo/:code" element={<PromoLinkPage />} /></Routes>
  </MemoryRouter></LanguageProvider></Provider>,
);

test('гость по ссылке: код сохраняется до входа, сервер не спрашиваем', () => {
  openLink({ isAuthenticated: false });
  expect(screen.getByText('Код сохранён')).toBeInTheDocument();
  expect(screen.getByText('ABCD-EFGH')).toBeInTheDocument();
  expect(readPromo().code).toBe('ABCD-EFGH');
  expect(clientService.subscription.redeem).not.toHaveBeenCalled();
});

test('вошедший применяет одним нажатием; скидка остаётся ждать окна записи', async () => {
  clientService.subscription.redeem.mockResolvedValueOnce({ kind: 'ai', aiCredits: 5, aiBonus: 7 });
  openLink({ isAuthenticated: true, role: 'client' });
  fireEvent.click(screen.getByRole('button', { name: 'Применить код' }));
  expect(await screen.findByText('Готово: +5 вопросов elex. В запасе 7')).toBeInTheDocument();
  expect(readPromo()).toBeNull();
});

test('код на скидку: подсказываем про запись и оставляем код для окна записи', async () => {
  clientService.subscription.redeem.mockRejectedValueOnce({ response: { status: 400, data: { reason: 'atBooking' } } });
  openLink({ isAuthenticated: true, role: 'client' });
  fireEvent.click(screen.getByRole('button', { name: 'Применить код' }));
  await waitFor(() => expect(readPromo()?.booking).toBe(true));
  expect(screen.getByRole('button', { name: 'Найти юриста' })).toBeInTheDocument();
});

test('ожидающий код живёт 30 дней', () => {
  savePromo('OLD1');
  const v = JSON.parse(localStorage.getItem('pendingPromo'));
  localStorage.setItem('pendingPromo', JSON.stringify({ ...v, at: Date.now() - 31 * 86400000 }));
  expect(readPromo()).toBeNull();
  dropPromo();
  expect(adminService.promos).toEqual({});
});
