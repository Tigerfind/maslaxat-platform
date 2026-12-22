import React from 'react';
import { vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LanguageProvider } from '../../i18n';
import CaseChain from './CaseChain';
import { iconOf } from './chainIcons';
import { artOf, partOf } from './chainArt';
import { canLink, fallOf, kinOf, partiesOf, stepsOf, withBoard } from './chainLinks';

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
  const cols = {};
  container.querySelectorAll('[data-link]').forEach((b) => { (cols[b.closest('.chain-spot').style.left] = cols[b.closest('.chain-spot').style.left] || []).push(b.dataset.link); });
  expect(Object.values(cols)).toEqual([['e1', 'e4'], ['e2'], ['e3']]);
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
  expect(container.querySelector(`[data-link="${id}"]`).dataset.col).toBe('3'); // встал следом за e3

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

test('на доске «Стороны»: человек слева в строке своей компании, вид и сторона над именем, «проверьте имя»; открыть компанию — светятся её звенья', () => {
  localStorage.clear();
  const { container } = render(<LanguageProvider><CaseChain chain={chain} parties={parties} defaultShape="board" /></LanguageProvider>);
  const spot = (id) => container.querySelector(`[data-link="${id}"]`).closest('.chain-spot');
  expect(container.querySelector('.chain-col-h').textContent).toBe('Стороны');
  expect(spot('p2').textContent).toMatch(/учредитель[\s\S]*Юсупов А\. А\.[\s\S]*Проверьте имя/);
  expect(spot('p1').textContent).toMatch(/ООО · другая сторона[\s\S]*Шахар Маркет/);
  expect(parseFloat(spot('p2').style.left)).toBeLessThan(parseFloat(spot('p1').style.left));
  expect(container.querySelector('[data-link="p1"] .chain-art').dataset.art).toBe('company');
  fireEvent.click(container.querySelector('[data-link="p1"]'));
  expect(container.querySelector('[data-link="e3"]').dataset.role).toBe('down');
  expect(container.querySelector('[data-link="e4"]').dataset.role).toBe('far');
  expect(screen.getByText(/учредитель · 60%/, { selector: 'p' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Нитью' }));
  expect(container.querySelector('.chain-who-list').textContent).toMatch(/Юсупов А\. А\. — учредитель · 60%, ООО «Шахар Маркет»/);
});

test('лист двигают: первая перестановка закрепляет всю картину, «Вернуть как было» возвращает и сама отменяется', async () => {
  localStorage.clear();
  const onBoardSave = vi.fn(async (b) => ({ rev: 1, pos: b.pos }));
  const { container } = render(<LanguageProvider><CaseChain chain={chain} defaultShape="board" onBoardSave={onBoardSave} /></LanguageProvider>);
  const left = (id) => parseFloat(container.querySelector(`[data-link="${id}"]`).closest('.chain-spot').style.left);
  const was = left('e2');
  await act(async () => { fireEvent.keyDown(container.querySelector('[data-link="e2"]'), { key: 'ArrowRight', altKey: true }); });
  expect(left('e2')).toBe(was + 24);
  expect(Object.keys(onBoardSave.mock.calls[0][0].pos).sort()).toEqual(['e1', 'e2', 'e3', 'e4']);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Вернуть как было' })); });
  expect(left('e2')).toBe(was);
  expect(onBoardSave).toHaveBeenLastCalledWith({ pos: {} });
  await act(async () => { fireEvent.click(container.querySelector('.chain-note button')); });
  expect(left('e2')).toBe(was + 24);
});

test('нить открывает карточку: кто, что сделал, чем подтверждено; слой гасит свои листы; новое подсвечено', () => {
  localStorage.clear();
  const own = chain.map((e) => (e.id === 'e4' ? { ...e, part: 'court', added: 'T1' } : e));
  const { container } = render(<LanguageProvider><CaseChain chain={own} parties={parties} defaultShape="board" grown={{ at: 'T1', n: 1, docs: ['иск.pdf'] }} /></LanguageProvider>);
  fireEvent.click(container.querySelector('[data-thread="p1>e3"]'));
  const card = container.querySelector('.chain-board-more');
  expect(card.querySelector('[data-fact="who"]').textContent).toMatch(/Шахар Маркет/);
  expect(card.querySelector('[data-fact="did"]').textContent).toMatch(/должен/);
  expect(card.querySelector('[data-fact="proof"]')).toBeTruthy();
  expect(container.querySelector('[data-link="e4"]').dataset.fresh).toBe('');
  expect(container.querySelector('.chain-grown').textContent).toMatch(/\+1 · иск\.pdf/);
  fireEvent.click(screen.getByRole('button', { name: /^Суд/ }));
  expect(container.querySelector('[data-link="e4"]')).toBeNull();
  expect(container.querySelector('[data-link="e1"]')).toBeTruthy();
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

test('рисунок и раздел листа по смыслу: договор, накладная, обязанность, претензия, ответ, иск, холдинг', () => {
  const art = (title, more = {}) => artOf({ title, proof: 'document', ...more });
  expect(['Договор поставки № 14/24', 'Накладная № 187', 'Претензия № 31', 'Ответ на претензию', 'Исковое заявление', 'Решение суда', 'Акт сверки'].map((x) => art(x)))
    .toEqual(['contract', 'waybill', 'claim', 'reply', 'lawsuit', 'ruling', 'act']);
  expect(art('Оплатить в течение 30 дней', { duty: { state: 'broken' } })).toBe('duty');
  expect(art('Сертификат качества', { proof: 'missing' })).toBe('missing');
  expect(artOf({ kind: 'company', name: 'Холдинг «Савдо Групп»' })).toBe('holding');
  expect(['Договор', 'Накладная', 'Претензия', 'Иск'].map((x) => partOf({ title: x }))).toEqual([1, 2, 3, 4]);
});

test('большое дело: сначала суть, «+N» раскрывает соседей, «Показать всё», выключенный вид нити пропадает', () => {
  localStorage.clear();
  const big = Array.from({ length: 12 }, (_, i) => ({ id: `e${i + 1}`, title: `Письмо ${i + 1}`, proof: 'document', from: i === 0 ? [] : [{ id: i < 4 ? 'e1' : 'e2', why: '' }] }));
  const { container } = render(<LanguageProvider><CaseChain chain={big} defaultShape="board" /></LanguageProvider>);
  const seen = () => [...container.querySelectorAll('.chain-board [data-link]')].map((x) => x.dataset.link);
  expect(seen()).not.toContain('e9');
  const plus = container.querySelector('[data-link="e2"]').parentElement.querySelector('.chain-plus');
  expect(plus.textContent).toMatch(/^\+\d+$/);
  fireEvent.click(plus);
  expect(seen()).toContain('e9');
  fireEvent.click(screen.getByRole('button', { name: /Показать всё дело/ }));
  expect(seen().length).toBe(12);
});

test('«Проверить связи»: счёт нитей по тому, на чём стоят концы, и список «проверьте» — сначала то, чего нет', () => {
  localStorage.clear();
  const items = [
    { id: 'e1', title: 'Договор', proof: 'document', from: [] },
    { id: 'e2', title: 'Ответ на претензию', proof: 'check', from: [{ id: 'e1', why: '' }] },
    { id: 'e3', title: 'Сертификат качества', proof: 'missing', from: [{ id: 'e2', why: '' }] },
  ];
  const ps = [{ id: 'p1', kind: 'company', name: 'ООО «Шахар Маркет»', side: 'theirs', seen: true, ties: [{ to: 'e1', label: 'покупатель' }] }];
  const onAttach = vi.fn();
  const { container } = render(<LanguageProvider><CaseChain chain={items} parties={ps} defaultShape="board" onAttach={onAttach} /></LanguageProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Проверить связи' }));
  const counts = Object.fromEntries([...container.querySelectorAll('.chain-sure')].map((x) => [x.dataset.sure, x.querySelector('b').textContent]));
  expect(counts).toEqual({ good: '1', warn: '1', bad: '1' });
  const rows = [...container.querySelectorAll('.chain-check p[data-sure]')].map((x) => x.textContent);
  expect(rows[0]).toMatch(/Сертификат качества — бумаги нет в деле/);
  expect(rows[1]).toMatch(/Ответ на претензию — вывод elɘx, цитата в документах не найдена/);
  fireEvent.click(container.querySelector('.chain-check').querySelector('button:last-child'));
  expect(onAttach).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
  expect(container.querySelector('.chain-check')).toBeNull();
});

test('«А если её не примут?»: что падает следом, что устоит на другой бумаге, Esc возвращает', () => {
  localStorage.clear();
  const items = [
    { id: 'e1', title: 'Договор', proof: 'document', from: [] },
    { id: 'e2', title: 'Накладная', proof: 'document', from: [{ id: 'e1', why: '' }] },
    { id: 'e3', title: 'Акт сверки', proof: 'document', from: [{ id: 'e1', why: '' }] },
    { id: 'e4', title: 'Долг', proof: 'document', from: [{ id: 'e2', why: '' }, { id: 'e3', why: '' }] },
    { id: 'e5', title: 'Претензия', proof: 'document', from: [{ id: 'e2', why: '' }] },
  ];
  expect(fallOf(items, 'e1')).toMatchObject({ gone: new Set(['e2', 'e3', 'e4', 'e5']), held: [] });
  const { container } = render(<LanguageProvider><CaseChain chain={items} defaultShape="board" /></LanguageProvider>);
  fireEvent.click(container.querySelector('[data-link="e2"]'));
  fireEvent.click(screen.getByRole('button', { name: 'А если её не примут?' }));
  expect(container.querySelector('.chain-what').textContent).toMatch(/Без «Накладная» рушится: Претензия[\s\S]*Устоит, держится на другом: Долг — ещё на «Акт сверки»/);
  expect(container.querySelector('[data-link="e5"]').dataset.fall).toBe('gone');
  expect(container.querySelector('[data-link="e4"]').dataset.fall).toBe('held');
  expect(container.querySelector('[data-link="e2"]').dataset.fall).toBe('out');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(container.querySelector('.chain-what')).toBeNull();
  expect(container.querySelector('[data-link="e5"]').dataset.fall).toBeUndefined();
});

test('«Связь верна»: отметка уходит на сервер, нить зеленеет в проверке; «неверна» убирает нить, «Вернуть» возвращает', async () => {
  localStorage.clear();
  const items = [
    { id: 'e1', title: 'Договор', proof: 'document', from: [] },
    { id: 'e2', title: 'Ответ на претензию', proof: 'check', from: [{ id: 'e1', why: 'ссылается' }] },
    { id: 'e3', title: 'Претензия', proof: 'document', from: [{ id: 'e1', why: '' }] },
  ];
  const onBoardSave = vi.fn(async (b) => ({ ...b, rev: b.rev + 1, marks: b.marks.map((m) => ({ ...m, by: 'lawyer' })) }));
  const { container } = render(<LanguageProvider><CaseChain chain={items} defaultShape="board" board={{}} onBoardSave={onBoardSave} /></LanguageProvider>);
  fireEvent.click(container.querySelector('[data-link="e2"]'));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Связь верна' })); });
  expect(onBoardSave.mock.calls[0][0].marks).toEqual([{ from: 'e1', to: 'e2', ok: true }]);
  expect(container.querySelector('.chain-board-more').textContent).toMatch(/подтвердил юрист/);
  fireEvent.click(screen.getByRole('button', { name: 'Проверить связи' }));
  expect(Object.fromEntries([...container.querySelectorAll('.chain-sure')].map((x) => [x.dataset.sure, x.querySelector('b').textContent]))).toEqual({ good: '2', warn: '0', bad: '0' });
  fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
  fireEvent.click(container.querySelector('[data-link="e3"]'));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'неверна' })); });
  expect(onBoardSave.mock.calls[1][0].marks).toEqual([{ from: 'e1', to: 'e2', ok: true, by: 'lawyer' }, { from: 'e1', to: 'e3', ok: false }]);
  expect(container.querySelector('.chain-board-more').textContent).not.toMatch(/Следует из/);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Вернуть' })); });
  expect(onBoardSave.mock.calls[2][0].marks).toEqual([{ from: 'e1', to: 'e2', ok: true, by: 'lawyer' }]);
});
