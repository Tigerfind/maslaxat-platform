import { afterEach, test, expect } from 'vitest';
import { canOpenMeeting } from './meetingLauncher';

afterEach(() => { delete window.Capacitor; });

// 1.0 в магазинах без звонков: в приложении звонок не открыть, переписку — можно; на сайте всё как было
test('в приложении видео, аудио и Zoom не открываются, чат открывается; на сайте открывается всё', () => {
  const call = [{ type: 'video' }, { type: 'phone' }, { type: 'chat', meetingProvider: 'zoom' }];
  for (const c of call) expect(canOpenMeeting(c)).toBe(true);
  window.Capacitor = { isNativePlatform: () => true };
  for (const c of call) expect(canOpenMeeting(c)).toBe(false);
  expect(canOpenMeeting({ type: 'chat' })).toBe(true);
});
