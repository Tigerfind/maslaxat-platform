import { spread, formatsText } from './LawyerRow';

test('из дня берём первое, последнее и равномерно между ними; мало времени — показываем всё', () => {
  expect(spread([9, 10, 11, 12, 13, 14, 15])).toEqual([9, 11, 13, 15]);
  expect(spread([9, 10])).toEqual([9, 10]);
});

test('форматы одной строкой без дублей: webrtc и video — одно «видео», Zoom только если подключён', () => {
  const t = (k) => ({ 'lawyerCatalog.fmt_chat': 'чат', 'lawyerCatalog.fmt_audio': 'звонок', 'lawyerCatalog.fmt_video': 'видео', 'lawyerCatalog.fmt_zoom': 'Zoom' }[k]);
  expect(formatsText({ consultationFormats: ['chat', 'audio', 'webrtc', 'video', 'zoom'] }, t)).toBe('Чат, звонок, видео');
  expect(formatsText({ consultationFormats: ['webrtc'], zoomAvailable: true }, t)).toBe('Видео, Zoom');
  expect(formatsText({}, t)).toBe('');
});
