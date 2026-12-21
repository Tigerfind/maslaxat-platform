import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { GiftPage } from './GiftPage';

vi.mock('react-redux', () => ({ useSelector: (f) => f({ auth: { user: { name: 'Шахзод И.' }, isAuthenticated: true } }) }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => <div>{children}</div> }));
vi.mock('../../services/api', () => ({ default: { post: vi.fn() } }));
vi.mock('react-toastify', () => ({ toast: { info: vi.fn(), error: vi.fn(), success: vi.fn() } }));
vi.mock('../../i18n', () => ({ useTranslation: () => ({ t: (k, p) => (p ? `${k}|${Object.values(p).join('|')}` : k) }) }));

test('подарок: сумма = цена тарифа × месяцы, открытка обновляется, без сервера — честное «скоро»', async () => {
  api.post.mockRejectedValue({ response: { status: 404 } });
  render(<MemoryRouter><GiftPage /></MemoryRouter>);
  expect(screen.getByText(/897/)).toBeInTheDocument(); // Про 299 000 × 3
  fireEvent.click(screen.getByRole('button', { name: 'gift.monthsN|12' }));
  expect(screen.getByText(/3[\s ]588[\s ]000/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('gift.cardTitle|Шахзод|aiLimit.plan_pro|12');
  fireEvent.click(screen.getByRole('button', { name: 'gift.pay' }));
  await waitFor(() => expect(toast.info).toHaveBeenCalledWith('gift.soon'));
});
