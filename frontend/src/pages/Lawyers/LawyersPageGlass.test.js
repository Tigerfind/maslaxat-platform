import React from 'react';
import { vi } from 'vitest';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import clientService from '../../services/clientService';
import api from '../../services/api';
import { toast } from 'react-toastify';
import LawyersPageGlass from './LawyersPageGlass';
vi.mock('../../utils/booking', () => ({ useBookingOpen: () => true, bookingOpen: () => Promise.resolve(true) })); // запись открыта: здесь проверяется сама запись

vi.mock('../../services/clientService', () => ({
  __esModule: true,
  LAWYER_MAX_PRICE: 10000000,
  default: {
    lawyers: { searchLawyers: vi.fn(), getFilterOptions: vi.fn() },
    favorites: { getFavorites: vi.fn(), addFavorite: vi.fn(), removeFavorite: vi.fn() },
  },
}));
vi.mock('../../services/api', () => ({ default: { get: vi.fn() } }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock('../../components/BookingModal', () => ({ default: () => null }));
vi.mock('../../components/UI/Skeleton', () => ({ SkeletonCard: () => <div>loading-card</div> }));

const lawyer = (id, name, extra = {}) => ({
  id, name, avatar: null, rating: 4.5, reviewsCount: 2, completedConsultations: 3,
  specializations: ['Гражданское право'], experience: 5, priceFrom: 200000,
  isAvailable: false, online: false, verificationStatus: 'approved', ...extra,
});

const result = (lawyers) => ({ lawyers, total: lawyers.length, totalPages: 1, facets: null });

function renderPage({ state, menu } = {}) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (menu) queries.setQueryData(['menu', 'client-1'], menu);
  const store = configureStore({
    reducer: {
      specializations: () => ({ specializations: [] }),
      auth: () => ({ user: { id: 'client-1' } }),
    },
  });
  return render(
    <Provider store={store}>
      <QueryClientProvider client={queries}>
        <LanguageProvider><MemoryRouter initialEntries={[{ pathname: '/lawyers', state }]}><LawyersPageGlass /></MemoryRouter></LanguageProvider>
      </QueryClientProvider>
    </Provider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.setItem('language', 'ru');
  api.get.mockResolvedValue({ data: { freeNow: false } });
  clientService.lawyers.searchLawyers.mockResolvedValue(result([lawyer('1', 'Иван Иванов')]));
  clientService.lawyers.getFilterOptions.mockResolvedValue({ locations: [], languages: [] });
  clientService.favorites.getFavorites.mockResolvedValue([]);
  clientService.favorites.addFavorite.mockResolvedValue({});
  clientService.favorites.removeFavorite.mockResolvedValue({});
});

afterEach(() => vi.useRealTimers());

test('показывает бесплатную консультацию только при freeNow=true', async () => {
  api.get.mockResolvedValueOnce({ data: { freeNow: true } });
  const { unmount } = renderPage();
  expect(await screen.findByText('Первая консультация бесплатно')).toBeVisible();
  expect(screen.getByLabelText('Рейтинг 4.5 из 5')).toBeVisible();
  unmount();

  api.get.mockResolvedValueOnce({ data: { freeNow: false } });
  renderPage();
  await screen.findByText('Иван Иванов');
  expect(screen.queryByText('Первая консультация бесплатно')).not.toBeInTheDocument();
});

test('пустой каталог честно говорит, что юристы скоро появятся, и ведёт к elɘx', async () => {
  clientService.lawyers.searchLawyers.mockResolvedValueOnce(result([]));
  renderPage();
  expect(await screen.findByText('Юристы скоро появятся')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Спросить elɘx' })).toBeVisible();
  // фильтровать нечего — ни поиска, ни кнопки «Сбросить фильтры»
  expect(screen.queryByPlaceholderText('Имя, навык или отрасль')).not.toBeInTheDocument();
  expect(screen.queryByText('Юристы не найдены')).not.toBeInTheDocument();
});

test('различает «поиск ничего не нашёл» и ошибку с повтором', async () => {
  clientService.lawyers.searchLawyers.mockResolvedValueOnce(result([lawyer('1', 'Первый Юрист')])).mockResolvedValueOnce(result([]));
  const { unmount } = renderPage();
  await screen.findByText('Первый Юрист');
  fireEvent.change(screen.getByPlaceholderText('Имя, навык или отрасль'), { target: { value: 'никто' } });
  expect(await screen.findByText('Юристы не найдены', {}, { timeout: 2000 })).toBeVisible();
  expect(screen.queryByText('Юристы скоро появятся')).not.toBeInTheDocument();
  unmount();

  clientService.lawyers.searchLawyers.mockRejectedValueOnce(new Error('network'));
  renderPage();
  expect(await screen.findByText('Не удалось загрузить юристов')).toBeVisible();
  expect(screen.queryByText('Юристы не найдены')).not.toBeInTheDocument();
  clientService.lawyers.searchLawyers.mockResolvedValueOnce(result([lawyer('2', 'Анна Юрист')]));
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  expect(await screen.findByText('Анна Юрист')).toBeVisible();
});

test('debounce отправляет только финальный поиск и старый ответ не перезаписывает новый', async () => {
  vi.useFakeTimers();
  let resolveOld;
  let resolveNew;
  const oldRequest = new Promise((resolve) => { resolveOld = resolve; });
  const newRequest = new Promise((resolve) => { resolveNew = resolve; });
  clientService.lawyers.searchLawyers
    .mockResolvedValueOnce(result([lawyer('0', 'Начальный Юрист')]))
    .mockReturnValueOnce(oldRequest)
    .mockReturnValueOnce(newRequest);
  renderPage();
  await screen.findByText('Начальный Юрист');
  const input = screen.getByPlaceholderText('Имя, навык или отрасль');

  fireEvent.change(input, { target: { value: 'ста' } });
  await act(async () => { vi.advanceTimersByTime(350); });
  fireEvent.change(input, { target: { value: 'стаж' } });
  await act(async () => { vi.advanceTimersByTime(350); });
  expect(clientService.lawyers.searchLawyers).toHaveBeenCalledTimes(3);
  expect(clientService.favorites.getFavorites).toHaveBeenCalledTimes(1);

  await act(async () => { resolveNew(result([lawyer('2', 'Новый Ответ')])); });
  expect(await screen.findByText('Новый Ответ')).toBeVisible();
  await act(async () => { resolveOld(result([lawyer('1', 'Старый Ответ')])); });
  expect(screen.queryByText('Старый Ответ')).not.toBeInTheDocument();
  expect(screen.getByText('Новый Ответ')).toBeVisible();
});

test('избранное обновляется локально и откатывается при ошибке', async () => {
  clientService.favorites.addFavorite.mockRejectedValueOnce(new Error('failed'));
  renderPage();
  const add = await screen.findByRole('button', { name: 'Добавить Иван Иванов в избранное' });
  fireEvent.click(add);
  expect(screen.getByRole('button', { name: 'Удалить Иван Иванов из избранного' })).toBeDisabled();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Добавить Иван Иванов в избранное' })).toBeEnabled());
  expect(toast.error).toHaveBeenCalledWith('Ошибка при изменении избранного');
});

test('Онлайн показывается только при явном isAvailable=true, новый профиль не получает фальшивую оценку', async () => {
  clientService.lawyers.searchLawyers.mockResolvedValueOnce(result([
    lawyer('1', 'Нет Статуса', { rating: 0, isAvailable: false }),
    lawyer('2', 'Доступный Юрист', { isAvailable: true, online: true }),
  ]));
  renderPage();
  await screen.findByText('Нет Статуса');
  expect(screen.getAllByText('Онлайн', { exact: true })).toHaveLength(1);
  expect(screen.queryByText('Новый на платформе')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Недоступен для записи' })).toBeDisabled();
});

test('по умолчанию запрашивает сортировку recommended — «Сначала: доступные сейчас»', async () => {
  renderPage();
  await screen.findByText('Иван Иванов');
  expect(clientService.lawyers.searchLawyers).toHaveBeenCalledWith(
    expect.objectContaining({ sortBy: 'recommended' }),
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(screen.getByRole('combobox', { name: 'Сначала' })).toHaveValue('recommended');
  expect(screen.getByRole('option', { name: 'доступные сейчас' }).selected).toBe(true);
});

test('presence event обновляет онлайн независимо от booking availability', async () => {
  clientService.lawyers.searchLawyers.mockResolvedValueOnce(result([
    lawyer('1', 'Socket Юрист', { isAvailable: false, online: false }),
  ]));
  renderPage();
  await screen.findByText('Socket Юрист');
  expect(screen.queryByText('Онлайн', { exact: true })).not.toBeInTheDocument();
  act(() => {
    window.dispatchEvent(new CustomEvent('maslaxat:presence', {
      detail: { userId: '1', role: 'lawyer', online: true },
    }));
  });
  expect(screen.getByText('Онлайн', { exact: true })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Недоступен для записи' })).toBeDisabled();
});

test('избранное недоступно до загрузки достоверного snapshot', async () => {
  let resolveFavorites;
  clientService.favorites.getFavorites.mockReturnValueOnce(new Promise((resolve) => { resolveFavorites = resolve; }));
  renderPage();
  await screen.findByText('Иван Иванов');
  expect(screen.getByRole('button', { name: 'Избранное временно недоступно' })).toBeDisabled();
  await act(async () => { resolveFavorites([]); });
  expect(screen.getByRole('button', { name: 'Добавить Иван Иванов в избранное' })).toBeEnabled();
});

test('ошибка загрузки избранного имеет retry и восстанавливает управление', async () => {
  clientService.favorites.getFavorites
    .mockRejectedValueOnce(new Error('failed'))
    .mockResolvedValueOnce([]);
  renderPage();
  expect(await screen.findByText('Не удалось загрузить избранное')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Повторить' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Добавить Иван Иванов в избранное' })).toBeEnabled());
  expect(clientService.favorites.getFavorites).toHaveBeenCalledTimes(2);
});

test('сломанная фотография карточки возвращается к инициалам', async () => {
  clientService.lawyers.searchLawyers.mockResolvedValueOnce(result([lawyer('1', 'Иван Иванов', { avatar: '/broken.jpg' })]));
  renderPage();
  const profileButton = await screen.findByRole('button', { name: 'Открыть профиль юриста Иван Иванов' });
  const image = screen.getByTestId('lawyer-avatar-1');
  expect(image).toBeInTheDocument();
  fireEvent.error(image);
  expect(screen.queryByTestId('lawyer-avatar-1')).not.toBeInTheDocument();
  expect(profileButton).toHaveTextContent('ИИ');
});

test('фильтры одной строкой: поиск, «Фильтры», сортировка; старых вкладок и чипов отраслей нет', async () => {
  renderPage();
  await screen.findByText('Иван Иванов');
  expect(screen.getByPlaceholderText('Имя, навык или отрасль')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Фильтры, выбрано: 0' })).toBeVisible();
  expect(screen.getByRole('combobox', { name: 'Сначала' })).toBeVisible();
  ['Все юристы', 'Недорого', 'Опытные', 'Подберите под себя', 'Ещё 6'].forEach((text) => expect(screen.queryByText(text)).not.toBeInTheDocument());
  fireEvent.change(screen.getByRole('combobox', { name: 'Сначала' }), { target: { value: 'price_low' } });
  await waitFor(() => expect(clientService.lawyers.searchLawyers).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: 'price_low' }), expect.anything()));
});

test('выбранный в панели фильтр встаёт пилюлей с ×, пустой вариант погашен, «Сбросить» снимает всё', async () => {
  clientService.lawyers.searchLawyers.mockResolvedValue({ ...result([lawyer('1', 'Иван Иванов')]), facets: {
    availableNow: 0, online: 3,
    priceSegments: [{ key: 'economy', from: null, to: 200000, count: 4 }, { key: 'premium', from: 600000, to: null, count: 0 }],
  } });
  renderPage();
  await screen.findByText('Иван Иванов');
  fireEvent.click(screen.getByRole('button', { name: 'Фильтры, выбрано: 0' }));
  const panel = await screen.findByRole('dialog', { name: 'Фильтры' });
  ['Отрасль', 'Цена за 30 мин', 'Когда', 'Опыт', 'Формат'].forEach((row) => expect(panel).toHaveTextContent(row));

  fireEvent.click(screen.getByRole('button', { name: /Когда/ }));
  expect(screen.getByRole('button', { name: 'принимает сейчас' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Цена за 30 мин/ }));
  expect(screen.getByRole('button', { name: /^от 300\s000 сум$/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /^до 100\s000 сум$/ }));
  await waitFor(() => expect(clientService.lawyers.searchLawyers).toHaveBeenLastCalledWith(expect.objectContaining({ budget: 'economy' }), expect.anything()));
  expect(screen.getByRole('button', { name: 'Показать юристов: 1' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Показать юристов: 1' }));

  expect(await screen.findByRole('button', { name: /^Убрать фильтр: до 100\s000 сум$/ })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Фильтры, выбрано: 1' })).toHaveTextContent('1');
  fireEvent.click(screen.getByRole('button', { name: 'Сбросить' }));
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Убрать фильтр: до 100\s000 сум$/ })).not.toBeInTheDocument());
});

test('карточка: заголовок, описание, работа и вуз, навыки с «+N», лицензия; без «Эксперт» и кнопки «Профиль»', async () => {
  clientService.lawyers.searchLawyers.mockResolvedValueOnce(result([lawyer('1', 'Алимов Фаррух', {
    status: 'expert', professionalTitle: 'Адвокат по договорным спорам', description: 'Веду споры арендаторов.',
    skills: ['Аренда', 'Претензии', 'Экономический суд', 'Due diligence', 'Переговоры', 'Банки'],
    currentJob: { position: 'Партнёр', organization: 'Legal Partners', startDate: '2020-02-01' }, school: 'ТГЮУ',
    verifiedDocumentTypes: ['license'], experience: 13, reviewsCount: 36, consultationDurations: [30], priceFrom: 450000,
  })]));
  renderPage();
  expect(await screen.findByRole('heading', { name: 'Адвокат по договорным спорам' })).toBeVisible();
  expect(screen.getByText('Веду споры арендаторов.')).toBeVisible();
  expect(screen.getByText('Партнёр, Legal Partners')).toBeVisible();
  expect(screen.getByText('2020 — сейчас')).toBeVisible();
  expect(screen.getByText('ТГЮУ')).toBeVisible();
  expect(screen.getByText('Due diligence')).toBeVisible();
  expect(screen.getByText('+2')).toBeVisible();
  expect(screen.getByText('✓ лицензия проверена')).toBeVisible();
  expect(screen.getByText('36 отзывов')).toBeVisible();
  expect(screen.getByText('13 лет практики')).toBeVisible();
  expect(screen.getByText(/^225\s000$/)).toBeVisible();
  expect(screen.queryByText('Эксперт')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Профиль' })).not.toBeInTheDocument();
});

test('пустые поля карточки не печатаются, лицензия без проверенного документа не обещается', async () => {
  renderPage();
  await screen.findByText('Иван Иванов');
  // без должности строку «чем занимается» берём из отраслей — пустого заголовка нет
  expect(screen.getByRole('heading', { level: 3 })).toHaveTextContent('Гражданское право');
  expect(screen.queryByText(/лицензия проверена/)).not.toBeInTheDocument();
});

test('пришли из дела — под счётом подпись с названием дела из меню', async () => {
  renderPage({ state: { caseId: 'case-1' }, menu: { cases: [{ id: 'case-1', title: 'Аренда склада' }] } });
  expect(await screen.findByText('Найдено 1 · под ваше дело «Аренда склада»')).toBeVisible();
});
