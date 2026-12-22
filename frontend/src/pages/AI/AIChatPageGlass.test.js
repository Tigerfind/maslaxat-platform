import React from 'react';
import { vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider } from 'react-query';
import { LanguageProvider } from '../../i18n';
import clientService from '../../services/clientService';
import AIChatPageGlass from './AIChatPageGlass';

vi.mock('../../services/clientService', () => ({ default: {
  aiChat: { getConversations: vi.fn(), getChatHistory: vi.fn(), sendMessage: vi.fn(), getCapabilities: vi.fn() },
  lawyers: { searchLawyers: vi.fn(() => Promise.resolve([])) },
  cabinet: { getCases: vi.fn(() => Promise.resolve([])) },
  memory: { get: vi.fn(() => Promise.resolve({ on: false, facts: [] })), turn: vi.fn(), forget: vi.fn(), forgetAll: vi.fn() },
} }));
vi.mock('../../components/GlassKit/GlassShell', () => ({ default: ({ children }) => <main>{children}</main> }));
vi.mock('../../services/api', () => ({ default: { get: vi.fn(() => Promise.resolve({ data: {} })), post: vi.fn(() => Promise.resolve({ data: {} })) } }));

// меню слева открывает беседу именно так: та же страница, новая запись в истории
const Menu = () => { const go = useNavigate(); return <button type="button" onClick={() => go('/ai', { state: { conversationId: 2 } })}>к беседе 2</button>; };

test('ответ не падает в чужую беседу, если её открыли, пока ИИ думал', async () => {
  Element.prototype.scrollIntoView = vi.fn();
  window.scrollTo = vi.fn();
  const chats = [{ id: 1, title: 'Первая' }, { id: 2, title: 'Вторая' }];
  clientService.aiChat.getConversations.mockResolvedValue(chats);
  clientService.aiChat.getChatHistory.mockImplementation((id) => Promise.resolve([{ text: `вопрос беседы ${id}`, isUser: true }]));
  let answer;
  clientService.aiChat.sendMessage.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
  const store = configureStore({ reducer: { auth: () => ({ user: { id: 'u', role: 'client' }, role: 'client', isAuthenticated: true }), specializations: () => ({ specializations: [] }) } });
  render(<Provider store={store}><QueryClientProvider client={new QueryClient()}><LanguageProvider><MemoryRouter><Menu /><AIChatPageGlass /></MemoryRouter></LanguageProvider></QueryClientProvider></Provider>);
  await screen.findByText(/вопрос беседы 1/);
  fireEvent.change(document.querySelector('textarea'), { target: { value: 'сколько ждать' } });
  fireEvent.click(document.querySelector('.send-btn'));
  await waitFor(() => expect(clientService.aiChat.sendMessage).toHaveBeenCalled());
  fireEvent.click(screen.getByText('к беседе 2'));
  await screen.findByText(/вопрос беседы 2/);
  await act(async () => answer({ message: 'Ответ для первой беседы', conversationId: 1 }));
  expect(document.querySelectorAll('[data-msg]')).toHaveLength(1); // ответ печатается по словам, поэтому считаем сообщения, а не ищем текст
  expect(screen.getByText(/вопрос беседы 2/)).toBeVisible();
});

const open = () => {
  Element.prototype.scrollIntoView = vi.fn();
  const store = configureStore({ reducer: { auth: () => ({ user: { id: 'u', role: 'client' }, role: 'client', isAuthenticated: true }), specializations: () => ({ specializations: [] }) } });
  return render(<Provider store={store}><QueryClientProvider client={new QueryClient()}><LanguageProvider><MemoryRouter><Menu /><AIChatPageGlass /></MemoryRouter></LanguageProvider></QueryClientProvider></Provider>);
};
const send = (value) => { fireEvent.change(document.querySelector('textarea'), { target: { value } }); fireEvent.click(document.querySelector('.send-btn')); };
const shown = (text) => [...document.querySelectorAll('[data-msg]')].filter((x) => x.textContent.includes(text)).length;

test('неудачный вопрос, отправленный снова из поля или кнопкой, стоит в ленте один раз; файл уходит и при повторе', async () => {
  clientService.aiChat.getConversations.mockResolvedValue([]);
  clientService.aiChat.sendMessage.mockReset().mockRejectedValue({ response: { status: 503, data: { error: 'сбой' } } });
  open();
  const file = new File(['x'], 'dogovor.pdf');
  fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [file] } });
  send('вернут ли залог');
  await screen.findByText('сбой');
  fireEvent.click(screen.getByText('Повторить'));
  await waitFor(() => expect(clientService.aiChat.sendMessage).toHaveBeenCalledTimes(2));
  expect(clientService.aiChat.sendMessage.mock.calls[1][2]).toEqual([file]);
  await screen.findByText('сбой');
  send('вернут ли залог');
  await waitFor(() => expect(clientService.aiChat.sendMessage).toHaveBeenCalledTimes(3));
  await screen.findByText('сбой');
  expect(shown('вернут ли залог')).toBe(1);
});

test('беседу открыли из меню раньше, чем пришла первая история: ленты не складываются', async () => {
  clientService.aiChat.getConversations.mockResolvedValue([{ id: 2, title: 'Вторая' }]);
  let first;
  clientService.aiChat.getChatHistory.mockReset().mockReturnValueOnce(new Promise((r) => { first = r; })).mockResolvedValue([{ text: 'мой вопрос', isUser: true }]);
  open();
  await waitFor(() => expect(first).toBeTruthy());
  fireEvent.click(screen.getByText('к беседе 2'));
  await screen.findByText('мой вопрос');
  await act(async () => first([{ text: 'мой вопрос', isUser: true }]));
  expect(shown('мой вопрос')).toBe(1);
});

test('английская беседа в русском интерфейсе: плашка «не подключён» на английском, вводный текст виден перед вопросами', async () => {
  const api = (await import('../../services/api')).default;
  api.get.mockResolvedValue({ data: { ai: false } });
  clientService.aiChat.getConversations.mockResolvedValue([{ id: 1, title: 'Deposit' }]);
  clientService.aiChat.getChatHistory.mockReset().mockResolvedValue([
    { text: 'My landlord keeps the deposit', isUser: true },
    { text: 'The deposit must be returned.\n\n1. Is there a written lease?', isUser: false, blocks: { lang: 'en', clarify: { question: 'Is there a written lease?', options: [], questions: [{ question: 'Is there a written lease?', options: ['Yes', 'No'] }] } } },
  ]);
  open();
  expect(await screen.findByText(/elɘx is not currently connected/)).toBeInTheDocument();
  expect(screen.getByText('The deposit must be returned.')).toBeInTheDocument();
  expect(screen.getAllByText('Is there a written lease?')).toHaveLength(1);
  api.get.mockResolvedValue({ data: {} });
});
