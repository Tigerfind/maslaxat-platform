import { vi } from 'vitest';
import { recordTrack } from './callRecord';

let recorder;
beforeEach(() => {
  window.MediaStream = class { constructor(tracks) { this.tracks = tracks; } };
  window.MediaRecorder = class {
    static isTypeSupported() { return true; }
    constructor() { recorder = this; this.state = 'recording'; }
    start() {} stop() { this.state = 'inactive'; }
  };
});
const chunk = (text) => recorder.ondataavailable({ data: new Blob([text]) });
const settled = () => new Promise((r) => setTimeout(r, 40));

test('куски идут по порядку в одну дорожку, обрыв связи повторяется с того же места', async () => {
  const send = vi.fn().mockResolvedValueOnce({ data: { take: 'client-0' } }).mockRejectedValueOnce(new Error('Network')).mockResolvedValue({ data: { take: 'client-0' } });
  recordTrack('c1', {}, send, 1);
  chunk('а'); chunk('б'); chunk('в');
  await settled();
  expect(send.mock.calls.map(([q]) => q)).toEqual(['?seq=0', '?seq=1&take=client-0', '?seq=1&take=client-0', '?seq=2&take=client-0']);
});

test('сервер отказал — больше ничего не шлём', async () => {
  const send = vi.fn().mockRejectedValue({ response: { status: 409 } });
  recordTrack('c1', {}, send, 1);
  chunk('а'); chunk('б');
  await settled();
  expect(send).toHaveBeenCalledTimes(1);
});
