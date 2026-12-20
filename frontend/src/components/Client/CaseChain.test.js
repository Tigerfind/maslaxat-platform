import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import CaseChain from './CaseChain';
import { kinOf } from './chainLinks';

const link = (id, from = [], more = {}) => ({ id, title: `Звено ${id}`, text: `текст ${id}`, proof: 'words', from: from.map((f) => ({ id: f, why: 'потому что' })), ...more });
const chain = [link('e1'), link('e2', ['e1']), link('e3', ['e2'], { duty: { who: 'Работодатель', to: 'Работник', due: '10.11.2026', state: 'broken' } }), link('e4')];

test('родня звена: причины до начала и все следствия, посторонние не попадают', () => {
  const kin = kinOf(chain, 'e2');
  expect([...kin.up]).toEqual(['e1']);
  expect([...kin.down]).toEqual(['e3']);
  expect(kin.links).toEqual([['e1', 'e2'], ['e2', 'e3']]);
});

test('петля в ответе ИИ не вешает страницу', () => {
  expect([...kinOf([link('a', ['b']), link('b', ['a'])], 'a').up]).toEqual(['b']);
});

test('нажатие на обязанность показывает, из чего она вытекает; остальные уходят в тень', () => {
  const { container } = render(<LanguageProvider><CaseChain chain={chain} /></LanguageProvider>);
  expect(screen.queryByText('текст e3')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Звено e3/ }));
  expect(screen.getByText('текст e3')).toBeTruthy();
  expect(container.querySelector('[data-link="e1"]').dataset.role).toBe('up');
  expect(container.querySelector('[data-link="e4"]').dataset.role).toBe('far');
});
