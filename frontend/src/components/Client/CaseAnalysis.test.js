import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { LanguageProvider } from '../../i18n';
import clientService from '../../services/clientService';
import CaseAnalysis from './CaseAnalysis';

vi.mock('../../services/clientService', () => ({ default: { cabinet: { getCaseAnalysis: vi.fn(), analyzeCase: vi.fn(), setCaseSteps: vi.fn() }, lawyers: {} } }));
vi.mock('../Matters/CostForecast', () => ({ default: () => null }));
vi.mock('../BookingModal', () => ({ default: () => null }));
vi.mock('../AILimitUpsell', () => ({ default: () => null }));
vi.mock('react-toastify', () => ({ toast: { error: vi.fn() } }));

const show = (props) => render(<LanguageProvider><QueryClientProvider client={new QueryClient()}><MemoryRouter><CaseAnalysis caseId="c1" onChanged={vi.fn()} {...props} /></MemoryRouter></QueryClientProvider></LanguageProvider>);
const item = (over) => ({ id: 'c1', title: 'Дело', status: 'ready', error: null, doneSteps: [], analysis: null, ...over });

test('готовый разбор: вывод, риски от высокого к низкому, отметка шага, пометка о несуществующей статье', async () => {
  const risk = (level, title) => ({ level, title, why: 'Потому что', fix: 'Исправить', quote: 'цитата из договора', refs: [] });
  clientService.cabinet.getCaseAnalysis.mockResolvedValue(item({ analysis: {
    summary: 'Увольнение можно оспорить', position: 'strong', positionReason: 'Приказа нет', risks: [risk('low', 'Мелочь'), risk('high', 'Срок')],
    chain: [
      { id: 'e1', title: 'Приняли на работу', text: 'Договор', date: '05.03.2025', proof: 'document', quote: 'принят на должность', source: { name: 'договор.pdf', page: 2 }, from: [] },
      { id: 'e2', title: 'Приказ', text: 'Не показали', date: '', proof: 'missing', from: [{ id: 'e1', why: 'увольнение оформляют приказом' }] },
    ], steps: [{ what: 'Запросить приказ', where: 'Работодатель', deadline: '' }], missing: [], questions: [], sources: [{ ref: 'ст. 9999 ТК РУз', missing: true }],
  } }));
  clientService.cabinet.setCaseSteps.mockResolvedValue({});
  show();
  expect(await screen.findByText('Сильная позиция')).toBeVisible();
  expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Срок', 'Мелочь']);
  expect(screen.getByText('Документом подтверждено 1 из 2')).toBeVisible();
  expect(screen.getByText(/договор.pdf, стр. 2/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Приказ' }));
  expect(screen.getByText(/увольнение оформляют приказом/)).toBeVisible();
  expect(screen.getByText(/такой статьи нет в нашей базе/)).toBeVisible();
  fireEvent.click(screen.getByRole('checkbox'));
  await waitFor(() => expect(clientService.cabinet.setCaseSteps).toHaveBeenCalledWith('c1', [0]));
  expect(screen.getByRole('checkbox')).toBeChecked();
});

test('папка без разбора: ИИ запускается только по кнопке', async () => {
  clientService.cabinet.getCaseAnalysis.mockResolvedValue(item({ status: null }));
  clientService.cabinet.analyzeCase.mockResolvedValue(item({ status: 'analyzing' }));
  show({ documents: [{ id: 'd1', name: 'договор.pdf' }] });
  fireEvent.click(await screen.findByRole('button', { name: 'Разобрать дело' }));
  expect(await screen.findByText(/Читаем документы/)).toBeVisible();
  expect(clientService.cabinet.analyzeCase).toHaveBeenCalledWith('c1', '', []);
});
