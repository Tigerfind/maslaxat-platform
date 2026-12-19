import { NAV, menuFor } from './GlassShell';

test('client desktop navigation contains the cabinet destinations in order', () => {
  expect(NAV.client.map((item) => item.key)).toEqual([
    '/dashboard', '/ai-chat', '/lawyers', '/cases', '/deadlines', '/documents', '/payments',
    '/consultations', '/messages', '/my-lawyers', '/calc', '/compare',
  ]);
});

const keys = (...args) => menuFor(...args).map((item) => item.key);

test('меню клиента растёт: сначала вопрос и инструменты, дело и юрист — по мере надобности', () => {
  expect(keys('client', {})).toEqual(['/dashboard', '/ai-chat', '/lawyers', '/documents', '/calc', '/compare']);
  expect(keys('client', { case: true })).toEqual(['/dashboard', '/ai-chat', '/lawyers', '/cases', '/deadlines', '/documents', '/calc', '/compare']);
  expect(keys('client', { case: true, lawyer: true })).toEqual(NAV.client.map((item) => item.key));
  // страница, на которой человек стоит, из меню не пропадает
  expect(keys('client', {}, '/consultations')).toContain('/consultations');
  // юриста и админа это не касается
  expect(keys('lawyer', {})).toEqual(NAV.lawyer.map((item) => item.key));
});
