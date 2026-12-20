import React from 'react';
import { expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { useBack } from './useBack';

const Card = () => <button type="button" onClick={useBack('/catalog')}>назад</button>;
const show = (start) => render(
  <MemoryRouter initialEntries={[start]}>
    <Routes>
      <Route path="/favorites" element={<Link to="/card">карточка</Link>} />
      <Route path="/catalog" element={<p>каталог</p>} />
      <Route path="/card" element={<Card />} />
    </Routes>
  </MemoryRouter>,
);

it('возвращает туда, откуда пришли', () => {
  show('/favorites');
  fireEvent.click(screen.getByText('карточка'));
  fireEvent.click(screen.getByText('назад'));
  expect(screen.getByText('карточка')).toBeInTheDocument();
});

it('по прямой ссылке ведёт на запасной адрес, а не из приложения', () => {
  show('/card');
  fireEvent.click(screen.getByText('назад'));
  expect(screen.getByText('каталог')).toBeInTheDocument();
});
