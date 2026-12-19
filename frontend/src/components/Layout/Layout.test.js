import React, { useEffect } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';
import { vi } from 'vitest';
import Layout from './Layout';

test('переход монтирует новую страницу один раз', async () => {
  const mounted = vi.fn();
  const Next = () => { useEffect(() => { mounted(); }, []); return <p>Новая</p>; };
  render(
    <MemoryRouter initialEntries={['/a']}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="a" element={<Link to="/b">Дальше</Link>} />
          <Route path="b" element={<Next />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByText('Дальше'));
  await screen.findByText('Новая');
  await new Promise((done) => { setTimeout(done, 700); }); // уход старой страницы длится 0.2 с
  expect(mounted).toHaveBeenCalledTimes(1);
});
