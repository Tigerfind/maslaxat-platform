import React from 'react';
import { vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import CaseChain from './CaseChain';
import { iconOf } from './chainIcons';
import { canLink, kinOf, partiesOf, stepsOf, withBoard } from './chainLinks';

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

test('начерченное встаёт в цепочку: свой лист с причиной, своя нить; петлю не протянуть', () => {
  const merged = withBoard(chain, { sheets: [{ id: 'u1', title: 'Звонок', by: 'client' }], links: [{ from: 'e3', to: 'u1' }, { from: 'e4', to: 'e2' }, { from: 'x', to: 'e1' }] });
  expect(merged.find((e) => e.id === 'u1')).toMatchObject({ proof: 'drawn', from: [{ id: 'e3', drawn: true }] });
  expect(merged.find((e) => e.id === 'e2').from.map((f) => f.id)).toEqual(['e1', 'e4']);
  expect(stepsOf(merged).get('u1')).toBe(3);
  expect(canLink(merged, 'e3', 'e1')).toBe(false); // e1 — причина e3: был бы круг
  expect(canLink(merged, 'e1', 'e2')).toBe(false); // уже есть
  expect(canLink(merged, 'e4', 'e3')).toBe(true);
});

test('на доске юрист кладёт свой лист отсюда и тянет нить; ошибка сохранения возвращает как было', async () => {
  localStorage.clear();
  const saved = [];
  const onBoardSave = vi.fn(async (b) => { saved.push(b); return { ...b, rev: b.rev + 1, sheets: b.sheets.map((x) => ({ by: 'lawyer', ...x })) }; });
  const { container } = render(<LanguageProvider><CaseChain chain={chain} defaultShape="board" board={{ rev: 4 }} onBoardSave={onBoardSave} /></LanguageProvider>);
  fireEvent.click(container.querySelector('[data-link="e3"]'));
  fireEvent.click(screen.getByRole('button', { name: 'Лист отсюда' }));
  fireEvent.change(screen.getByLabelText('Что случилось'), { target: { value: 'Звонок директору' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Положить на доску' })); });
  expect(saved[0]).toMatchObject({ rev: 4, sheets: [{ title: 'Звонок директору' }], links: [{ from: 'e3' }] });
  const id = saved[0].sheets[0].id;
  expect(container.querySelector(`[data-link="${id}"]`).textContent).toMatch(/Начертил юрист/);
  expect([...container.querySelectorAll('.chain-col')].length).toBe(4);

  fireEvent.click(container.querySelector('[data-link="e4"]'));
  fireEvent.click(screen.getByRole('button', { name: 'Протянуть нить' }));
  expect(container.querySelector('.chain-board').dataset.pick).toBe('');
  await act(async () => { fireEvent.click(container.querySelector('[data-link="e2"]')); });
  expect(saved[1]).toMatchObject({ rev: 5, links: [{ from: 'e3', to: id }, { from: 'e4', to: 'e2' }] });

  onBoardSave.mockRejectedValueOnce({ response: { data: { error: 'Доску только что изменили' } } });
  fireEvent.click(container.querySelector(`[data-link="${id}"]`));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Убрать лист' })); });
  await waitFor(() => expect(container.querySelector(`[data-link="${id}"]`)).toBeTruthy());
});

const parties = [
  { id: 'p1', kind: 'company', name: 'ООО «Шахар Маркет»', role: 'покупатель', side: 'theirs', seen: true, ties: [{ to: 'e3', label: 'должен' }] },
  { id: 'p2', kind: 'person', name: 'Юсупов А. А.', role: 'учредитель', side: 'theirs', seen: false, ties: [{ to: 'p1', label: 'учредитель · 60%' }] },
];

test('участники: человек компании встаёт внутрь её листа, начерченная нить к человеку не делает его шагом дела', () => {
  const board = { sheets: [{ id: 'u1', kind: 'person', title: 'Рахимов Т. Ш.', role: 'учредитель, 40%', side: 'theirs' }], links: [{ from: 'u1', to: 'p1' }, { from: 'e1', to: 'u1' }] };
  const who = partiesOf(parties, board, withBoard(chain, board));
  expect(who.inside.get('p2')).toMatchObject({ to: 'p1', label: 'учредитель · 60%' });
  expect(who.inside.get('u1')).toMatchObject({ to: 'p1', drawn: true });
  expect(who.byId.get('u1').ties.map((x) => x.to)).toEqual(['p1', 'e1']);
  expect(withBoard(chain, board).map((e) => e.id)).toEqual(['e1', 'e2', 'e3', 'e4']); // люди не попадают в звенья
});

test('на доске столбец «Кто участвует»: стороны, люди внутри компании, «проверьте имя»; открыть компанию — светятся её звенья', () => {
  localStorage.clear();
  const { container } = render(<LanguageProvider><CaseChain chain={chain} parties={parties} defaultShape="board" /></LanguageProvider>);
  const col = container.querySelector('.chain-who');
  expect(col.textContent).toMatch(/Кто участвует[\s\S]*Противная сторона[\s\S]*ООО «Шахар Маркет»[\s\S]*Юсупов А\. А\.[\s\S]*Проверьте имя/);
  expect(col.querySelectorAll('button[data-link]').length).toBe(1);
  fireEvent.click(container.querySelector('[data-link="p1"]'));
  expect(container.querySelector('[data-link="e3"]').dataset.role).toBe('down');
  expect(container.querySelector('[data-link="e4"]').dataset.role).toBe('far');
  expect(screen.getByText(/учредитель · 60%/, { selector: 'p' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Нитью' }));
  expect(container.querySelector('.chain-who-list').textContent).toMatch(/Юсупов А\. А\. — учредитель · 60%, ООО «Шахар Маркет»/);
});

test('значки листов по смыслу', () => {
  expect([iconOf({ title: 'Исковое заявление' }), iconOf({ title: 'Решение суда' }), iconOf({ title: 'Договор поставки' }), iconOf({ kind: 'person' }), iconOf({ proof: 'missing', title: 'Договор' })]).toEqual(['claim', 'ruling', 'contract', 'person', 'missing']);
});

test('«Спросить по делу»: кто за кем стоит — доска отвечает сама; вопрос к ИИ уходит с историей, ссылка открывает лист', async () => {
  localStorage.clear();
  const onAsk = vi.fn(async () => ({ text: 'Ссылаются на качество.', refs: ['e3'] }));
  const { container } = render(<LanguageProvider><CaseChain chain={chain} parties={parties} defaultShape="board" onAsk={onAsk} /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Кто за кем стоит?' }));
  expect(container.querySelector('.chain-ask-log').textContent).toMatch(/ООО «Шахар Маркет» \(покупатель\): Юсупов А\. А\. — учредитель · 60%/);
  expect(onAsk).not.toHaveBeenCalled();
  expect(container.querySelector('[data-link="p1"]').dataset.role).toBe('here');
  fireEvent.click(screen.getByRole('button', { name: 'Чего не хватает?' }));
  expect(container.querySelector('.chain-ask-log').textContent).toMatch(/Пустых мест на доске нет/);
  fireEvent.change(screen.getByLabelText('Вопрос по делу…'), { target: { value: 'Чем возражают?' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Спросить' })); });
  expect(onAsk).toHaveBeenCalledWith('Чем возражают?', expect.arrayContaining([{ role: 'user', content: 'Кто за кем стоит?' }]));
  expect(screen.getByText('Ссылаются на качество.')).toBeTruthy();
  expect(container.querySelector('[data-link="e3"]').dataset.role).toBe('here');
  onAsk.mockRejectedValueOnce({ response: { data: { error: 'Достигнут дневной лимит' } } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Кто кому что должен?' })); });
  expect(screen.getByText('Достигнут дневной лимит')).toBeTruthy();
});
