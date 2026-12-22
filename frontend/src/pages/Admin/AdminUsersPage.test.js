import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import { adminUserService } from '../../services/adminService';
import AdminUsersPage from './AdminUsersPage';

vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => children }));
vi.mock('../../services/adminService', () => ({ adminUserService: { getUsers: vi.fn(), reset2fa: vi.fn() } }));

test('сброс двухэтапного входа виден только там, где он включён, и просит подтверждения', async () => {
  localStorage.setItem('language', 'ru');
  const person = (id, more) => ({ id, name: id, email: `${id}@test.uz`, role: 'client', isActive: true, isVerified: true, ...more });
  adminUserService.getUsers.mockResolvedValue({ users: [person('with', { twoFactorEnabled: true }), person('without'), person('boss', { role: 'admin', twoFactorEnabled: true })] });
  adminUserService.reset2fa.mockResolvedValue({ success: true });
  render(<LanguageProvider><AdminUsersPage /></LanguageProvider>);
  const buttons = await screen.findAllByText('Сбросить двухэтапный вход');
  expect(buttons).toHaveLength(2); // одна строка: таблица и карточка для телефона, лишнюю скрывает CSS
  fireEvent.click(buttons[0]);
  expect(adminUserService.reset2fa).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Сбросить двухэтапный вход' }));
  await waitFor(() => expect(adminUserService.reset2fa).toHaveBeenCalledWith('with'));
});
