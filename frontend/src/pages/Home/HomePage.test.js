import React from 'react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import HomePage from './HomePage';
import TEXT from './homeText';
import { LanguageProvider } from '../../i18n';
import api from '../../services/api';
import clientService from '../../services/clientService';
import { pendingGuest } from '../../utils/guestAsk';

const open = () => render(
  <LanguageProvider><MemoryRouter initialEntries={['/']}><Routes><Route path="/" element={<HomePage />} /><Route path="/register" element={<p>регистрация</p>} /></Routes></MemoryRouter></LanguageProvider>,
);
const ask = (text) => {
  fireEvent.change(screen.getByRole('textbox'), { target: { value: text } });
  fireEvent.submit(screen.getByRole('textbox').closest('form'));
};

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });
afterEach(() => vi.restoreAllMocks());

test('вопрос показывает статьи, разбор ИИ приходит без входа и ждёт регистрации', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({ data: { laws: true } });
  const search = vi.spyOn(clientService.cabinet, 'searchLaws').mockResolvedValue([{ ref: 'ст. 161 ТК РУз', title: 'Прекращение договора', text: 'Текст', url: 'https://lex.uz/1' }]);
  open();
  ask('Коротко');
  expect(search).not.toHaveBeenCalled();
  expect(document.querySelector('.home-stale')).toBeTruthy(); // прошлые статьи не выдаём за ответ
  ask('Уволили без приказа и расчёта');
  expect(await screen.findByText('ст. 161 ТК РУз')).toBeTruthy();
  expect(document.querySelector('.home-stale')).toBeNull();
  const answer = { message: 'Увольнение без приказа незаконно.', blocks: { verdict: 'Увольнение без приказа незаконно.' }, sources: [], claim: 'a'.repeat(48) };
  const ai = vi.spyOn(clientService.aiChat, 'askGuest').mockResolvedValue(answer);
  fireEvent.click(screen.getByRole('button', { name: /Получить разбор от elex/ }));
  expect(await screen.findByText('Увольнение без приказа незаконно.')).toBeTruthy();
  expect(ai.mock.calls[0][0]).toBe('Уволили без приказа и расчёта');
  fireEvent.click(screen.getByRole('button', { name: /Сохранить в досье/ }));
  expect(screen.getByText('регистрация')).toBeTruthy();
  expect(pendingGuest()).toMatchObject({ question: 'Уволили без приказа и расчёта', claim: answer.claim });
});

test('статей нет — говорим об этом и оставляем разбор ИИ; ИИ недоступен — запись к юристу', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({ data: { laws: true } });
  vi.spyOn(clientService.cabinet, 'searchLaws').mockResolvedValue([]);
  vi.spyOn(clientService.aiChat, 'askGuest').mockRejectedValue({ response: { data: { code: 'GUEST_LIMIT' } } });
  open();
  ask('Сосед поёт по ночам громко');
  expect(await screen.findByText('Точной статьи не нашли — elex разберёт ситуацию подробнее')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Получить разбор от elex/ }));
  expect((await screen.findByRole('alert')).textContent).toContain('elex сейчас недоступен');
  expect(screen.getByRole('button', { name: /Записаться к юристу/ })).toBeTruthy();
});

test('юристы и диапазон цены — только из ответа сервера; пусто — блока нет', async () => {
  const get = vi.spyOn(api, 'get').mockResolvedValue({ data: { lawyers: [], priceRange: null } });
  const first = open();
  await waitFor(() => expect(get).toHaveBeenCalledWith('/lawyers/featured', expect.anything()));
  expect(screen.queryByText('Юристы на платформе')).toBeNull();
  first.unmount();
  get.mockResolvedValue({ data: { lawyers: [{ id: '1', name: 'Имя Фамилия', avatar: '/a.jpg', specialization: 'Семейное право', experience: 3, price: 150000 }], priceRange: { min: 150000, max: 400000 } } });
  open();
  expect(await screen.findByText('Юристы на платформе')).toBeTruthy();
  expect(screen.getByText('Стаж 3 года')).toBeTruthy();
  expect(document.querySelector('#money').textContent.replace(/\s/g, ' ')).toContain('Сейчас от 150 000 до 400 000 сум за час.');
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
