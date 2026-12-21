import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { LanguageProvider } from '../../i18n';
import DesktopHint from './DesktopHint';

const shown = (show = true) => render(<LanguageProvider><MemoryRouter><DesktopHint show={show} /></MemoryRouter></LanguageProvider>);

beforeEach(() => {
  localStorage.clear();
  window.matchMedia = (q) => ({ matches: q === '(pointer: fine)', addListener() {}, removeListener() {} });
});

test('ведёт на /desktop и после «Скрыть» больше не показывается', () => {
  const { unmount } = shown();
  expect(screen.getByRole('link').getAttribute('href')).toBe('/desktop');
  fireEvent.click(screen.getByRole('button'));
  expect(screen.queryByRole('link')).toBeNull();
  unmount();
  shown();
  expect(screen.queryByRole('link')).toBeNull();
});

test('без дел в работе и на телефоне не показывается', () => {
  shown(false);
  expect(screen.queryByRole('link')).toBeNull();
  window.matchMedia = () => ({ matches: false });
  shown();
  expect(screen.queryByRole('link')).toBeNull();
});
