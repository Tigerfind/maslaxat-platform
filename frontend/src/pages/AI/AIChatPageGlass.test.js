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
