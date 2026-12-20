import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { LanguageProvider, useTranslation } from '.';

const Show = () => { const { getCurrentLanguage, setLanguage } = useTranslation(); return <button type="button" onClick={() => setLanguage('ru')}>{getCurrentLanguage().code}</button>; };
const code = () => { const r = render(<LanguageProvider><Show /></LanguageProvider>); return r; };
const browser = (lang) => vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(lang);

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

test('язык по браузеру, выбор человека важнее и запоминается', () => {
  browser('en-US');
  const first = code();
  expect(screen.getByRole('button').textContent).toBe('ru');
  first.unmount();
  browser('uz-UZ'); // «ru» в памяти записался сам, это не выбор
  const second = code();
  expect(screen.getByRole('button').textContent).toBe('uzl');
  fireEvent.click(screen.getByRole('button'));
  second.unmount();
  code();
  expect(screen.getByRole('button').textContent).toBe('ru');
});
