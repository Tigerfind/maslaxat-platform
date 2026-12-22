import React from 'react';
import { vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import api from '../../services/api';
import { LanguageProvider } from '../../i18n';
import ReportDialog from './ReportDialog';

vi.mock('../../services/api', () => ({ default: { post: vi.fn() } }));
vi.mock('react-toastify', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

test('жалоба уходит админу обращением в поддержку: причина, слова человека и что обжалуют', async () => {
  api.post.mockResolvedValue({ data: {} });
  const onClose = vi.fn();
  render(<LanguageProvider><ReportDialog open onClose={onClose} subject="Жалоба на ответ elex" context={`Ответ elex:\n${'а'.repeat(6000)}`} /></LanguageProvider>);
  fireEvent.click(screen.getByLabelText('Оскорбления или угрозы'));
  fireEvent.change(screen.getByLabelText('Что случилось (необязательно)'), { target: { value: 'грубит' } });
  fireEvent.click(screen.getByRole('button', { name: 'Отправить жалобу' }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const [url, body] = api.post.mock.calls[0];
  expect(url).toBe('/support');
  expect(body.subject).toBe('Жалоба на ответ elex');
  expect(body.message.startsWith('Оскорбления или угрозы\nгрубит\n\nОтвет elex:')).toBe(true);
  expect(body.message.length).toBe(5000); // предел обращения на сервере
});
