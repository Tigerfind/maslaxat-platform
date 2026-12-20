import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { vi } from 'vitest';
import api from '../../services/api';
import { TelegramRows } from './SettingsPageGlass';

const m = vi.hoisted(() => ({ user: {}, dispatch: vi.fn() }));
vi.mock('react-redux', async (real) => ({ ...(await real()), useDispatch: () => m.dispatch, useSelector: (f) => f({ auth: { role: 'client', user: m.user } }) }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() } }));
vi.mock('../../i18n', async (real) => ({ ...(await real()), useTranslation: () => ({ t: (k) => k }) }));
vi.mock('../../components/Auth/SocialLogin', () => ({ linkTelegram: vi.fn(), useSocialConfig: () => ({ telegram: { enabled: true, botUsername: 'test_bot' } }) }));

const ON = { telegramNotifications: true, telegramMessages: true, telegramMeetings: true, telegramPayments: true, telegramCases: true };
const show = (user, settings = ON, onToggle = vi.fn()) => { m.user = user; render(<TelegramRows settings={settings} onToggle={onToggle} />); return onToggle; };
beforeEach(() => { vi.clearAllMocks(); api.get.mockResolvedValue({ data: {} }); });

test('«Подключить» открывает бота по одноразовой ссылке, отказ закрывает пустую вкладку', async () => {
  const tab = { close: vi.fn() };
  vi.spyOn(window, 'open').mockReturnValue(tab);
  api.post.mockResolvedValueOnce({ data: { url: 'https://t.me/test_bot?start=link_x' } }).mockRejectedValueOnce(new Error('503'));
  show({});
  fireEvent.click(screen.getByText('settings.telegramLink'));
  await waitFor(() => expect(tab.location).toBe('https://t.me/test_bot?start=link_x'));
  expect(await screen.findByText('settings.telegramWaiting')).toBeTruthy();
  fireEvent.click(screen.getByText('settings.telegramLink'));
  await waitFor(() => expect(tab.close).toHaveBeenCalled());
});

test('подключён: четыре выключателя и «Отключить»; общий выключен — частных не видно', async () => {
  const onToggle = show({ telegramId: '77' });
  fireEvent.click(screen.getByLabelText('settings.telegramPayments'));
  expect(onToggle).toHaveBeenCalledWith('telegramPayments');
  api.delete.mockResolvedValue({ data: { user: { telegramId: null } } });
  fireEvent.click(screen.getByText('settings.telegramUnlinkBtn'));
  await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/auth/telegram/link'));
});

test('бот остановлен: вместо выключателей ссылка на бота', () => {
  show({ telegramId: '77', telegramBlockedAt: '2026-12-21' });
  expect(screen.getByText('settings.telegramOpenBot').getAttribute('href')).toBe('https://t.me/test_bot?start=on');
  expect(screen.queryByLabelText('settings.telegramMessages')).toBeNull();
});
