import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { LanguageProvider } from '../../i18n';
import MatterPick from './MatterPick';

const matters = [{ id: 'm1', title: 'Взыскание зарплаты', client: { name: 'Каримова' } }, { id: 'm2', title: 'Аренда склада', client: { name: 'Ли' } }];
const view = (props) => render(<LanguageProvider><MatterPick matters={matters} onPin={() => {}} {...props} /></LanguageProvider>);

test('в новой беседе дела кнопками; нажатие закрепляет дело с именем клиента', () => {
  const onPin = vi.fn();
  view({ open: true, onPin });
  fireEvent.click(screen.getByRole('button', { name: /Взыскание зарплаты/ }));
  expect(onPin).toHaveBeenCalledWith({ id: 'm1', title: 'Взыскание зарплаты', client: 'Каримова' });
});

test('в начатой беседе список прячется за «По делу…», выбранное дело снимается крестиком', () => {
  const onPin = vi.fn();
  const { unmount } = view({ onPin });
  expect(screen.queryByRole('button', { name: /Аренда склада/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'По делу…' }));
  expect(screen.getByRole('button', { name: /Аренда склада/ })).toBeTruthy();
  unmount();
  view({ onPin, pinned: { id: 'm1', title: 'Взыскание зарплаты', client: 'Каримова' } });
  expect(screen.getByText(/Дело «Взыскание зарплаты», Каримова/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Спрашивать без дела' }));
  expect(onPin).toHaveBeenCalledWith(null);
});
