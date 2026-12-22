import React from 'react';
import { render } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import Thinking from './Thinking';

const camel = (props) => render(<LanguageProvider><Thinking stage="search" compact {...props} /></LanguageProvider>).container.querySelector('.camel-read');

test('листает бумаги, пока elex думает, и уходит, как только пошёл ответ', () => {
  expect(camel({ camel: true, writing: false })).toHaveAttribute('aria-hidden', 'true');
  expect(camel({ camel: true, writing: true })).toBeNull();
});

test('в кабинете юриста и у документа его нет', () => {
  expect(camel({ camel: false, writing: false })).toBeNull();
});
