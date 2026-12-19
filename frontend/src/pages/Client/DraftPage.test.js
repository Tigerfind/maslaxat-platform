import React from 'react';
import { vi } from 'vitest';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../../i18n';
import clientService from '../../services/clientService';
import DraftPage, { blanksOf, fillBlanks } from './DraftPage';

vi.mock('../../services/clientService', () => ({ default: { cabinet: { getCase: vi.fn() }, documents: { composeDraft: vi.fn(), saveDraft: vi.fn(), downloadDocument: vi.fn(), templates: vi.fn(() => Promise.resolve([])), templateSheet: vi.fn(), fillTemplate: vi.fn(), facts: vi.fn(() => Promise.resolve({ available: true, facts: {} })), forms: vi.fn(() => Promise.resolve({ forms: [] })), saveFacts: vi.fn() } } }));
vi.mock('../../services/matterService', () => ({ default: { list: vi.fn(() => Promise.resolve([])), sheets: vi.fn(() => Promise.resolve([])), sendSheet: vi.fn(), fillSheet: vi.fn(), remindSheet: vi.fn() } }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock('../../components/AILimitUpsell', () => ({ default: ({ open }) => (open ? <p>лимит</p> : null) }));
vi.mock('react-toastify', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const DRAFT = { title: 'Претензия', body: '> От кого: [ФИО]\n# Претензия\nВерните 5 000 000 сум.\nПодпись: ____ [ФИО]', warnings: ['10 дней'], sources: [] };
const show = (userId = 'u1', url = '/draft') => render(
  <Provider store={configureStore({ reducer: { auth: () => ({ user: { id: userId } }) } })}>
    <LanguageProvider><MemoryRouter initialEntries={[url]}><DraftPage /></MemoryRouter></LanguageProvider>
  </Provider>,
);
const compose = () => {
  fireEvent.change(screen.getByLabelText(/Что должно быть в документе/), { target: { value: 'Продавец не вернул мне 5 000 000 сум' } });
  fireEvent.click(screen.getByRole('button', { name: 'Составить' }));
};

beforeEach(() => { sessionStorage.clear(); vi.clearAllMocks(); });

test('пробел заполняется на листе сразу везде и уходит в Word; лист переживает обновление, но не смену человека', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:x');
  clientService.documents.composeDraft.mockResolvedValue(DRAFT);
  clientService.documents.saveDraft.mockResolvedValue({ id: 'd1', name: 'Претензия.docx' });
  clientService.documents.downloadDocument.mockResolvedValue(new Blob());
  const page = show();
  compose();
  const gaps = await screen.findAllByLabelText('ФИО');
  expect(gaps).toHaveLength(2);
  expect(screen.getByText('Осталось заполнить: 1')).toBeInTheDocument();
  expect(screen.getByText(/Проверьте: 10 дней/)).toBeInTheDocument();
  fireEvent.change(gaps[0], { target: { value: 'Каримов А.' } });
  expect(gaps[1]).toHaveValue('Каримов А.');
  expect(screen.getByText('Всё заполнено')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Скачать Word' }));
  await waitFor(() => expect(clientService.documents.downloadDocument).toHaveBeenCalledWith('d1'));
  expect(clientService.documents.saveDraft.mock.calls[0][0]).toMatchObject({ body: DRAFT.body, values: { ФИО: 'Каримов А.' } });
  page.unmount();
  const again = show();
  expect(screen.getAllByLabelText('ФИО')[0]).toHaveValue('Каримов А.');
  again.unmount();
  show('u2');
  expect(screen.getByRole('button', { name: 'Составить' })).toBeDisabled();
});

test('ошибка ИИ: рассказ на месте, причина видна', async () => {
  clientService.documents.composeDraft.mockRejectedValue({ response: { data: { error: 'ИИ сейчас занят другими вопросами. Попробуйте через минуту.' } } });
  show();
  compose();
  expect(await screen.findByText(/ИИ сейчас занят/)).toBeInTheDocument();
  expect(screen.getByLabelText(/Что должно быть в документе/)).toHaveValue('Продавец не вернул мне 5 000 000 сум');
});

test('пустые места: одинаковые считаются один раз, пустое значение остаётся скобкой', () => {
  expect(blanksOf('[ФИО], [дата], [ФИО]')).toEqual(['ФИО', 'дата']);
  expect(fillBlanks('[ФИО], [дата]', { ФИО: 'А', дата: ' ' })).toBe('А, [дата]');
});

test('свой шаблон открывается листом без ИИ, пробелы заполняются и уходят в Word', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:x');
  clientService.documents.templates.mockResolvedValue([{ id: 't1', name: 'Доверенность.docx' }]);
  clientService.documents.templateSheet.mockResolvedValue({ title: 'Доверенность', body: '# Доверенность\nЯ, [ФИО], доверяю.', blanks: 1 });
  clientService.documents.fillTemplate.mockResolvedValue({ id: 'd2', name: 'Доверенность.docx' });
  clientService.documents.downloadDocument.mockResolvedValue(new Blob());
  render(
    <Provider store={configureStore({ reducer: { auth: () => ({ user: { id: 'l1' } }) } })}>
      <LanguageProvider><MemoryRouter initialEntries={['/lawyer/templates']}><DraftPage role="lawyer" /></MemoryRouter></LanguageProvider>
    </Provider>,
  );
  expect(screen.queryByRole('button', { name: 'Составить' })).not.toBeInTheDocument();
  fireEvent.click(await screen.findByRole('button', { name: 'Доверенность.docx' }));
  fireEvent.change(await screen.findByLabelText('ФИО'), { target: { value: 'Рустам Алиев' } });
  fireEvent.click(screen.getByRole('button', { name: /Скачать/ }));
  await waitFor(() => expect(clientService.documents.fillTemplate).toHaveBeenCalledWith('t1', { values: { ФИО: 'Рустам Алиев' }, title: 'Доверенность' }));
  expect(clientService.documents.saveDraft).not.toHaveBeenCalled();
  expect(clientService.documents.composeDraft).not.toHaveBeenCalled();
});
