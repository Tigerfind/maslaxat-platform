import { NAV } from './GlassShell';

test('client desktop navigation contains the cabinet destinations in order', () => {
  expect(NAV.client.map((item) => item.key)).toEqual([
    '/dashboard', '/ai-chat', '/lawyers', '/cases', '/deadlines', '/documents', '/payments',
    '/consultations', '/messages', '/my-lawyers', '/calc', '/compare',
  ]);
});
