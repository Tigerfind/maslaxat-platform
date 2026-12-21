import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import QuickReplies from './QuickReplies';

vi.mock('../../i18n', async (real) => ({ ...(await real()), useTranslation: () => ({ t: (k) => (k === 'quickReplies.defaults' ? ['Привет'] : k) }) }));

test('нажатие вставляет заготовку, набранное запоминается и переживает перезагрузку, × убирает', () => {
  localStorage.clear();
  const onPick = vi.fn();
  const { rerender, unmount } = render(<QuickReplies userId="u1" draft="" onPick={onPick} />);
  fireEvent.click(screen.getByText('Привет'));
  expect(onPick).toHaveBeenCalledWith('Привет');
  rerender(<QuickReplies userId="u1" draft="  Жду документы " onPick={onPick} />);
  fireEvent.click(screen.getByText('quickReplies.save'));
  unmount();
  render(<QuickReplies userId="u1" draft="" onPick={onPick} />);
  expect(screen.getByText('Жду документы')).toBeTruthy();
  fireEvent.click(screen.getAllByLabelText('quickReplies.remove')[0]);
  expect(screen.queryByText('Привет')).toBeNull();
});
