import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import CaseChain from './CaseChain';
import { kinOf, stepsOf } from './chainLinks';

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

test('шаг на доске: правее самой дальней причины, петля не вешает', () => {
  const s = stepsOf([...chain, link('e5', ['e1', 'e3'])]);
  expect([s.get('e1'), s.get('e2'), s.get('e3'), s.get('e4'), s.get('e5')]).toEqual([0, 1, 2, 0, 3]);
  expect(stepsOf([link('a', ['b']), link('b', ['a'])]).size).toBe(2);
});

test('доской: листы встают по шагам, выбор запоминается, Esc снимает выделение', () => {
  localStorage.clear();
  const { container, unmount } = render(<LanguageProvider><CaseChain chain={chain} defaultShape="board" /></LanguageProvider>);
  const cols = [...container.querySelectorAll('.chain-col')].map((c) => [...c.querySelectorAll('[data-link]')].map((b) => b.dataset.link));
  expect(cols).toEqual([['e1', 'e4'], ['e2'], ['e3']]);
  fireEvent.click(container.querySelector('[data-link="e3"]'));
  expect(screen.getByText('текст e3')).toBeTruthy();
  expect(container.querySelector('[data-link="e4"]').dataset.role).toBe('far');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByText('текст e3')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Нитью' }));
  unmount();
  const again = render(<LanguageProvider><CaseChain chain={chain} defaultShape="board" /></LanguageProvider>);
  expect(again.container.querySelector('.chain-board')).toBeNull();
  expect(localStorage.getItem('chain-shape')).toBe('thread');
});
