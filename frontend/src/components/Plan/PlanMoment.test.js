import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import PlanMoment from './PlanMoment';

let plan = 'free';
vi.mock('react-redux', () => ({ useSelector: (f) => f({ auth: { user: { id: 'u1' }, role: 'client' } }) }));
vi.mock('../../services/clientService', () => ({ clientSubscriptionService: { getMy: () => Promise.resolve({ plan }) } }));
vi.mock('../../i18n', () => ({ useTranslation: () => ({ t: (k, p) => (p ? `${k}:${p.plan}` : k) }) }));

const show = () => render(<QueryClientProvider client={new QueryClient()}><PlanMoment /></QueryClientProvider>);

test('бесплатный → Про: заставка один раз, Esc закрывает, на <html> ставится data-plan', async () => {
  localStorage.setItem('plan-seen:u1', 'free');
  plan = 'pro';
  show();
  expect(await screen.findByRole('dialog')).toHaveAccessibleName('planMoment.title:aiLimit.plan_pro');
  expect(document.documentElement.dataset.plan).toBe('pro');
  await act(async () => {}); // обработчик Esc вешается эффектом после показа
  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  expect(localStorage.getItem('plan-seen:u1')).toBe('pro');
});

test('первый вход уже на Про — заставки нет (не знаем, что было раньше)', async () => {
  localStorage.clear();
  plan = 'pro';
  show();
  await act(() => new Promise((r) => setTimeout(r, 20)));
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
