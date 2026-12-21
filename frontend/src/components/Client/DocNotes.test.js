import React from 'react';
import { render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import DocNotes from './DocNotes';

test('справка: цель в заголовке, только непустые разделы', () => {
  render(<LanguageProvider><DocNotes notes={[{ purpose: 'lawyer', summary: 'Аренда на год.', points: ['п. 2: плата'], dates: [], todo: ['Проверить акт'] }]} /></LanguageProvider>);
  expect(screen.getByText('Справка · для юриста')).toBeInTheDocument();
  expect(screen.getByText('Аренда на год.')).toBeInTheDocument();
  expect(screen.getByText('Проверить акт').closest('ol')).not.toBeNull();
  expect(screen.queryByText('Сроки и суммы')).toBeNull();
});

test('без справок ничего не рисует', () => {
  const { container } = render(<LanguageProvider><DocNotes notes={[]} /></LanguageProvider>);
  expect(container).toBeEmptyDOMElement();
});
