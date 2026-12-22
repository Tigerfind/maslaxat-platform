const test = require('node:test');
const assert = require('node:assert/strict');
const { todayOf, groupByClient, elapsedSeconds, clock, shortClock, leftDesk, splitAway, minutesToRecord, recentFirst, newsOf, pageUrl, downloadOf } = require('../logic');

const T = Date.parse('2026-12-20T10:00:00Z');
const iso = (min) => new Date(T + min * 60000).toISOString();
const at = (min) => T + min * 60000;

test('время идёт без прошлых пауз и стоит на текущей', () => {
  assert.equal(elapsedSeconds(null, T), 0);
  assert.equal(elapsedSeconds({ startedAt: iso(0), pausedAt: null, pausedSeconds: 0 }, at(84)), 84 * 60);
  assert.equal(elapsedSeconds({ startedAt: iso(0), pausedAt: null, pausedSeconds: 600 }, at(84)), 74 * 60);
  assert.equal(elapsedSeconds({ startedAt: iso(0), pausedAt: iso(30), pausedSeconds: 600 }, at(84)), 20 * 60);
  assert.equal(elapsedSeconds({ startedAt: iso(1), pausedAt: null, pausedSeconds: 0 }, at(0)), 0); // часы компьютера отстают
});

test('часы', () => {
  assert.equal(clock(5047), '1:24:07');
  assert.equal(shortClock(5047), '1:24');
  assert.equal(clock(0), '0:00:00');
});

test('пауза только когда человек ушёл после запуска таймера', () => {
  assert.equal(leftDesk({ idle: 299, now: at(60), since: at(0) }), false);
  assert.equal(leftDesk({ idle: 300, now: at(60), since: at(0) }), true);
  assert.equal(leftDesk({ idle: 0, now: at(60), since: at(0), locked: true }), true);
  // нажал «Начать» и сразу ушёл: счётчик простоя старше запуска на доли секунды
  assert.equal(leftDesk({ idle: 300, now: at(5), since: at(0) + 900 }), true);
  // таймер включили с телефона, компьютер к тому времени давно стоял
  assert.equal(leftDesk({ idle: 3600, now: at(60), since: at(10) }), false);
  assert.equal(leftDesk({ idle: 3600, now: at(60), since: at(10), locked: true }), false);
});

test('отлучка делится на посчитанное до паузы и выпавшее', () => {
  assert.deepEqual(splitAway({ from: at(0), pausedAt: at(5), back: at(12) }), { cut: 300, lost: 7 });
  assert.deepEqual(splitAway({ from: at(0), pausedAt: at(5), back: null }), { cut: 300, lost: 0 });
  // связи не было, пауза не дошла: сервер посчитал всё
  assert.deepEqual(splitAway({ from: at(0), pausedAt: null, back: at(12) }), { cut: 720, lost: 0 });
});

test('вычет при остановке', () => {
  assert.equal(minutesToRecord(3600, 0), undefined);
  assert.equal(minutesToRecord(3600, 59), undefined);
  assert.equal(minutesToRecord(3601, 300), 56);
  assert.equal(minutesToRecord(100, 300), 1);
});

test('сначала дела, где работали последними; закрытых нет', () => {
  const list = [
    { id: 'a', status: 'active', acceptedAt: iso(0), entries: [] },
    { id: 'b', status: 'active', acceptedAt: iso(0), entries: [{ startedAt: iso(5) }] },
    { id: 'c', status: 'closed', acceptedAt: iso(9), entries: [] },
    { id: 'd', status: 'active', acceptedAt: iso(0), entries: [], running: { startedAt: iso(8) } },
  ];
  assert.deepEqual(recentFirst(list).map((m) => m.id), ['d', 'b', 'a']);
});

test('уведомление ведёт на свою страницу сайта, чужой адрес не открываем', () => {
  const id = '063f3203-b96b-4a44-ad36-5531d65964e9';
  assert.deepEqual(newsOf({ type: 'chat_message', metadata: { consultationId: id } }), { kind: 'newMessage', id, page: `/consultations/chat/${id}` });
  assert.equal(newsOf({ type: 'consultation_started', metadata: { consultationId: id, missedCall: true } }).kind, 'missedCall');
  assert.equal(newsOf({ type: 'consultation_started', metadata: { consultationId: id } }), null);
  assert.equal(newsOf({ type: 'chat_message', metadata: { consultationId: '/evil.uz/x' } }), null);
  assert.equal(newsOf(), null);
  assert.equal(pageUrl('/lawyer/matters', 'https://site.uz'), 'https://site.uz/lawyer/matters');
  assert.equal(pageUrl('//evil.uz/x', 'https://site.uz'), null);
  assert.equal(pageUrl('javascript:alert(1)', 'https://site.uz'), null);
});

test('новая версия: сравниваем числа, а не строки', () => {
  const { newer } = require('../logic');
  assert.equal(newer('0.2.0', '0.1.9'), true);
  assert.equal(newer('0.10.0', '0.9.0'), true);
  assert.equal(newer('0.1.0', '0.1.0'), false);
  assert.equal(newer('0.0.9', '0.1.0'), false);
  assert.equal(newer(undefined, '0.1.0'), false);
});

test('«Скачать» открывает установщик под этот компьютер, чужой адрес — нет', () => {
  const site = 'https://emaslaxat.com';
  const info = { page: '/desktop', mac: 'https://dl.emaslaxat.com/a.dmg', macIntel: 'https://dl.emaslaxat.com/i.dmg', win: 'https://dl.emaslaxat.com/w.exe' };
  assert.equal(downloadOf(info, 'darwin', 'arm64', site), 'https://dl.emaslaxat.com/a.dmg');
  assert.equal(downloadOf(info, 'darwin', 'x64', site), 'https://dl.emaslaxat.com/i.dmg');
  assert.equal(downloadOf(info, 'win32', 'x64', site), 'https://dl.emaslaxat.com/w.exe');
  assert.equal(downloadOf({ ...info, mac: 'https://evil.uz/a.dmg' }, 'darwin', 'arm64', site), 'https://emaslaxat.com/desktop');
  assert.equal(downloadOf({ ...info, win: 'http://dl.emaslaxat.com/w.exe' }, 'win32', 'x64', site), 'https://emaslaxat.com/desktop');
  assert.equal(downloadOf({ version: '1' }, 'linux', 'x64', site), 'https://emaslaxat.com/desktop');
});

test('дела по клиентам: порядок недавних, поиск по клиенту и делу', () => {
  const rows = [{ id: 1, client: 'Каримова', title: 'Аренда склада' }, { id: 2, client: 'Ахмедов', title: 'Развод' }, { id: 3, client: 'Каримова', title: 'Долг поставщика' }];
  assert.deepEqual(groupByClient(rows).map((g) => [g.client, g.matters.map((m) => m.id)]), [['Каримова', [1, 3]], ['Ахмедов', [2]]]);
  assert.deepEqual(groupByClient(rows, ' кАри ').map((g) => g.matters.length), [2]);
  assert.deepEqual(groupByClient(rows, 'долг').map((g) => g.matters.map((m) => m.id)), [[3]]);
  assert.deepEqual(groupByClient(rows, 'нет такого'), []);
});

test('сегодня: записи за этот день и идущий таймер, клиентов без повторов', () => {
  const now = Date.parse('2026-12-22T15:00:00');
  const matters = [
    { client: { id: 'k' }, entries: [{ startedAt: '2026-12-22T09:00:00', minutes: 50 }, { startedAt: '2026-12-21T18:00:00', minutes: 300 }], running: { startedAt: '2026-12-22T14:30:00' } },
    { client: { id: 'k' }, entries: [{ startedAt: '2026-12-22T11:00:00', minutes: 20 }] },
    { client: { id: 'a' }, entries: [{ startedAt: '2026-12-22T12:00:00', minutes: 30 }] },
    { client: { id: 'z' }, entries: [{ startedAt: '2026-12-20T12:00:00', minutes: 30 }] },
  ];
  assert.deepEqual(todayOf(matters, now, 61), { minutes: 50 + 2 + 20 + 30, clients: 2 });
  assert.deepEqual(todayOf([], now), { minutes: 0, clients: 0 });
});
