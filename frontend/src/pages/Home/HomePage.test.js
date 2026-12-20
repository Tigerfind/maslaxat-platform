import React from 'react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import HomePage from './HomePage';
import TEXT from './homeText';
import { LanguageProvider } from '../../i18n';
import api from '../../services/api';
import clientService from '../../services/clientService';

const open = () => render(
  <LanguageProvider><MemoryRouter initialEntries={['/']}><Routes><Route path="/" element={<HomePage />} /><Route path="/register" element={<p>регистрация</p>} /></Routes></MemoryRouter></LanguageProvider>,
);
const ask = (text) => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  fireEvent.submit(screen.getByRole('textbox').closest('form'));
};

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });
afterEach(() => vi.restoreAllMocks());

test('вопрос показывает статьи на листе и едет через вход в разбор', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({ data: { laws: true } });
  const search = vi.spyOn(clientService.cabinet, 'searchLaws').mockResolvedValue([{ ref: 'ст. 161 ТК РУз', title: 'Прекращение договора', text: 'Текст', url: 'https://lex.uz/1' }]);
  open();
  ask('Коротко');
  expect(search).not.toHaveBeenCalled();
  expect(document.querySelector('.home-stale')).toBeTruthy(); // прошлые статьи не выдаём за ответ
  ask('Уволили без приказа и расчёта');
  expect(await screen.findByText('ст. 161 ТК РУз')).toBeTruthy();
  expect(document.querySelector('.home-stale')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Получить разбор от ИИ/ }));
  expect(sessionStorage.getItem('caseDraft')).toBe('Уволили без приказа и расчёта');
  expect(screen.getByText('регистрация')).toBeTruthy();
});

test('без базы законов на сервере вопрос сразу едет ко входу, а не в пустой поиск', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({ data: { laws: false } });
  const search = vi.spyOn(clientService.cabinet, 'searchLaws');
  open();
  await waitFor(() => expect(screen.getByRole('textbox').closest('form').textContent).toContain('Задать вопрос'));
  ask('Уволили без приказа и расчёта');
  expect(search).not.toHaveBeenCalled();
  expect(sessionStorage.getItem('caseDraft')).toBe('Уволили без приказа и расчёта');
});

test('на трёх языках одинаковый набор текстов', () => {
  const shape = (v) => (Array.isArray(v) ? v.map(shape) : typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, s]) => [k, shape(s)])) : typeof v);
  expect(shape(TEXT.uz)).toEqual(shape(TEXT.ru));
  expect(shape(TEXT.en)).toEqual(shape(TEXT.ru));
});
