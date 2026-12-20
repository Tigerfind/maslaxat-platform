import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import ProtectedRoute from './ProtectedRoute';
import { forgetPath, rememberPath, returnPath } from '../utils/returnPath';

const open = (auth, path) => render(
  <Provider store={configureStore({ reducer: { auth: () => auth } })}><MemoryRouter initialEntries={[path]}><Routes>
    <Route path="/login" element={<p>вход</p>} />
    <Route path="*" element={<ProtectedRoute><p>страница</p></ProtectedRoute>} />
  </Routes></MemoryRouter></Provider>);

beforeEach(forgetPath);

test('открыл ссылку без входа — после входа вернётся на неё, и только один раз', () => {
  const page = open({ isAuthenticated: false }, '/consultations/video/7?a=1');
  expect(screen.getByText('вход')).toBeTruthy();
  expect(returnPath()).toBe('/consultations/video/7?a=1');
  page.unmount();
  open({ isAuthenticated: true, role: 'client' }, '/consultations/video/7?a=1');
  expect(screen.getByText('страница')).toBeTruthy();
  expect(returnPath()).toBeNull();
});

test('чужой сайт вместо страницы не подставить', () => {
  rememberPath('//evil.example');
  expect(returnPath()).toBeNull();
});
