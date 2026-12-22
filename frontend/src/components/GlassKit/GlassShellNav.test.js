import { NAV, SUBTABS, menuFor, sectionOf, tabsFor } from './GlassShell';
import { caseRows, clientRows } from './MenuTree';

const keys = (...args) => menuFor(...args).map((item) => item.key);
const tabs = (...args) => tabsFor(...args).map(([key]) => key);
const t = (key, p) => (p ? `${key} ${Object.values(p).join('/')}` : key);

test('меню клиента: вопрос, под ним юрист, цепь дела и инструменты; «Обзора» нет — его место заняли дела с доской; дела появляются с первым делом', () => {
  expect(keys('client', {})).toEqual(['/ai-chat', '/lawyers', '/case-chain', '/calc']);
  expect(keys('client', { case: true })).toEqual(NAV.client.map((item) => item.key));
  expect(keys('client', {}, '/cases')).toContain('/cases'); // раздел, где человек стоит, из меню не пропадает
  expect(keys('lawyer', {})).toEqual(NAV.lawyer.map((item) => item.key));
});

test('ни одна прежняя страница не потерялась: каждая — пункт меню или вкладка раздела', () => {
  const reach = (role) => NAV[role].flatMap(({ key }) => [key, ...(SUBTABS[key] || []).map(([k]) => k)]);
  // /dashboard из меню убран по решению владельца 21.12; адрес открывается по старым ссылкам
  expect(reach('client')).toEqual(expect.arrayContaining(['/ai-chat', '/lawyers', '/my-lawyers', '/calc', '/compare', '/draft', '/documents', '/cases', '/deadlines', '/consultations', '/messages', '/payments']));
  expect(reach('lawyer')).toEqual(expect.arrayContaining(['dashboard', 'ai', 'consultations', 'matters', 'clients', 'schedule', 'deadlines', 'calc', 'compare', 'templates', 'analytics', 'reviews', 'profile/edit'].map((k) => `/lawyer/${k}`)));
  expect(sectionOf('client', '/payments')).toBe('/cases');
  expect(sectionOf('lawyer', '/lawyer/reviews')).toBe('/lawyer/profile/edit');
  expect(tabs('client', { case: true }, '/cases')).toEqual(['/cases', '/deadlines']); // юриста ещё нет — встреч и платежей не видно
  expect(tabs('client', {}, '/cases')).toEqual([]);
  expect(tabs('lawyer', {}, '/lawyer/schedule')).toEqual(['/lawyer/consultations', '/lawyer/deadlines', '/lawyer/schedule']);
});

test('папка дела показывает только то, что есть, а беседу с ИИ юрист не видит', () => {
  const alone = { id: 'c', documents: 2, conversationId: 'x' };
  const of = (c) => caseRows(c, t, 'ru').map((r) => r.key);
  expect(of(alone)).toEqual(['board', 'documents', 'ai', 'call']); // доска есть у каждого дела, даже пустая
  const led = { ...alone, lawyer: 'Каримова', chat: { id: 'k', unread: 2 }, meeting: { id: 'm', status: 'accepted', startAt: new Date() }, work: { status: 'active', minutes: 180, hoursTo: 8, owed: null }, deadline: { title: 'Жалоба', dueAt: new Date() } };
  expect(of(led)).toEqual(['board', 'chat', 'meeting', 'documents', 'deadline', 'pay', 'ai']);
  const rows = Object.fromEntries(caseRows(led, t, 'ru').map((r) => [r.key, r]));
  expect(rows.pay.note).toBe('menu.hoursOf 3/8');
  expect(rows.ai.note).toBe('menu.onlyYou');
  expect(caseRows({ ...led, work: { ...led.work, owed: { id: 5 } } }, t, 'ru').find((r) => r.key === 'pay').to).toBe('/invoices/5');
  const forLawyer = clientRows({ id: 'p', matters: [{ id: 'm', title: 'Иск', shared: false, minutes: 0, hoursTo: 8, status: 'active' }] }, t, 'ru');
  expect(forLawyer.map((r) => r.key)).toEqual(['work-m']); // материалы закрыты — строки нет
});
