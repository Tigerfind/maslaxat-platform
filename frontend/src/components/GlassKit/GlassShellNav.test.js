import { NAV, menuFor, sectionOf, tabsFor } from './GlassShell';

test('client desktop navigation contains the cabinet destinations in order', () => {
  expect(NAV.client.map((item) => item.key)).toEqual([
    '/dashboard', '/ai-chat', '/lawyers', '/calc', '/cases', '/documents', '/payments',
    '/consultations', '/messages',
  ]);
});

const keys = (...args) => menuFor(...args).map((item) => item.key);

test('меню клиента растёт: сначала вопрос и инструменты, дело и юрист — по мере надобности', () => {
  expect(keys('client', {})).toEqual(['/dashboard', '/ai-chat', '/lawyers', '/calc', '/documents']);
  expect(keys('client', { case: true })).toEqual(['/dashboard', '/ai-chat', '/lawyers', '/calc', '/cases', '/documents']);
  expect(keys('client', { case: true, lawyer: true })).toEqual(NAV.client.map((item) => item.key));
  // страница, на которой человек стоит, из меню не пропадает
  expect(keys('client', {}, '/consultations')).toContain('/consultations');
  // юриста и админа это не касается
  expect(keys('lawyer', {})).toEqual(NAV.lawyer.map((item) => item.key));
});

test('убранные из меню страницы стоят вкладками своего раздела', () => {
  expect(sectionOf('client', '/deadlines')).toBe('/cases');
  expect(sectionOf('client', '/my-lawyers')).toBe('/lawyers');
  expect(sectionOf('client', '/compare')).toBe('/calc');
  expect(sectionOf('lawyer', '/lawyer/compare')).toBe('/lawyer/compare');
  const tabs = (...args) => tabsFor(...args).map(([key]) => key);
  expect(tabs('client', {}, '/calc')).toEqual(['/calc', '/compare', '/draft']);
  expect(tabs('client', {}, '/cases')).toEqual([]); // сроков ещё нет — одна вкладка не рисуется
  expect(tabs('client', { case: true }, '/cases')).toEqual(['/cases', '/deadlines']);
  expect(tabs('client', {}, '/my-lawyers')).toEqual(['/lawyers', '/my-lawyers']); // страница, на которой стоят, не пропадает
  expect(tabs('lawyer', {}, '/lawyer/calc')).toEqual([]);
});
