const { initSignaling } = require('../src/socket/signaling');
const phoneService = require('../src/services/phoneService');
const { resetDb, models, makeClient, makeLawyer } = require('./helpers');

// Маленький Socket.IO: комнаты и люди в них, остальное — настоящий signaling.js
function stage() {
  let connect;
  const all = new Map();
  const emit = (room, event, data, but) => all.forEach((s) => { if (s !== but && (s.id === room || s.rooms.has(room))) s.got.push([event, data]); });
  signaling = initSignaling({
    use() {}, on: (_, fn) => { connect = fn; }, emit() {},
    to: (room) => ({ emit: (event, data) => emit(room, event, data) }),
    in: (room) => ({ emit: (event, data) => emit(room, event, data), fetchSockets: async () => [...all.values()].filter((s) => s.rooms.has(room)) }),
  });
  let n = 0;
  return (user) => {
    const on = {}, got = [];
    const s = {
      id: `s${n += 1}`, rooms: new Set(), got, userId: user.id, userName: user.name, userRole: user.role, userAvatar: user.avatar,
      data: { userId: user.id, role: user.role }, handshake: { headers: { host: 'api.test', 'x-forwarded-proto': 'https' } },
      join: (r) => s.rooms.add(r), leave: (r) => s.rooms.delete(r), on: (event, fn) => { on[event] = fn; },
      emit: (event, data) => got.push([event, data]), to: (room) => ({ emit: (event, data) => emit(room, event, data, s) }),
      disconnect: () => s.gone('server namespace disconnect'),
      do: (event, data, ack) => on[event](data, ack),
      gone: (reason) => { all.delete(s.id); on.disconnect(reason); },
      heard: (event) => got.filter(([e]) => e === event).map(([, data]) => data),
    };
    all.set(s.id, s);
    connect(s);
    return s;
  };
}

let client, lawyer, meeting, open, pushed, signaling;
beforeAll(async () => {
  await resetDb();
  client = await makeClient('flow-c@test.uz');
  lawyer = (await makeLawyer('flow-l@test.uz')).user;
  await lawyer.update({ avatar: '/uploads/avatar-1.png' });
});
beforeEach(async () => {
  const now = Date.now();
  meeting = await models.Consultation.create({
    clientId: client.id, lawyerId: lawyer.id, type: 'video', meetingProvider: 'webrtc', status: 'accepted', question: 'q',
    scheduledStartAt: new Date(now), scheduledEndAt: new Date(now + 30 * 60e3),
  });
  pushed = [];
  jest.spyOn(phoneService, 'ring').mockImplementation(async (_, who) => { pushed.push(who); return 1; });
  jest.spyOn(phoneService, 'hush').mockImplementation(async (_, id, skip) => { pushed.push({ hush: id, skip }); });
  open = stage();
});
afterEach(() => { signaling.stop(); jest.restoreAllMocks(); }); // иначе звонок дозвонит 45 секунд уже в чужом тесте
const about = () => ({ consultationId: meeting.id });
const accept = (s) => new Promise((r) => { s.do('call-accept', about(), r); });
const enter = (s, seat) => s.do('join-room', { ...about(), seat });
const missed = () => models.Notification.count({ where: { userId: client.id } });

test('во входящем есть время, роль и полный адрес фото', async () => {
  const web = open(client), caller = open(lawyer);
  await caller.do('call-user', about());
  const [{ webOpen, ...call }] = web.heard('incoming-call'); // webOpen — только для программы на компьютере
  expect(call).toMatchObject({ callerRole: 'lawyer', startsAt: meeting.scheduledStartAt.toISOString(), callerAvatar: 'https://api.test/uploads/avatar-1.png' });
  expect(call.key).toBeUndefined(); // ключ отказа знает только телефон
  expect(pushed[0]).toMatchObject({ ...call, key: expect.stringMatching(/^\w{32}$/) });
});

test('отказали раньше, чем Apple ответила серверу, — звонящий узнаёт, пропущенного нет', async () => {
  const before = await missed();
  phoneService.ring.mockImplementation(async (_, who) => { phoneService.onDecline(meeting.id, who.key, 'телефон'); return 1; });
  const caller = open(lawyer);
  await caller.do('call-user', about());
  expect(caller.heard('call-declined')).toHaveLength(1);
  expect(caller.heard('call-ringing')).toHaveLength(0);
  expect(await missed()).toBe(before);
});

test('ответить можно один раз; снятый звонок в пустую комнату не ведёт', async () => {
  const caller = open(lawyer), web = open(client), phone = open(client);
  await caller.do('call-user', about());
  expect(await accept(web)).toEqual({ ok: true });
  expect(phone.heard('call-cancelled')).toHaveLength(1);
  expect(await accept(phone)).toEqual({ ok: false });
  expect(await accept(open(lawyer))).toEqual({ ok: false });
});

test('звонок снят, но звонящий ещё ждёт в комнате — ответить можно', async () => {
  const caller = open(lawyer), web = open(client);
  await enter(caller);
  expect(await accept(web)).toEqual({ ok: true });
  await enter(web);
  expect(await accept(open(client))).toEqual({ ok: false }); // с этого аккаунта уже в разговоре
});

test('связь звонящего мигнула: телефон звонит дальше и второй раз не звонит', async () => {
  const before = await missed();
  const web = open(client), caller = open(lawyer);
  await enter(caller, 'страница');
  await caller.do('call-user', about());
  const again = open(lawyer); // прежнее соединение сервер ещё считает живым
  await enter(again, 'страница');
  await again.do('call-user', about());
  expect(web.heard('incoming-call')).toHaveLength(1);
  expect(web.heard('call-cancelled')).toHaveLength(0);
  expect(pushed).toHaveLength(1);
  again.gone('client namespace disconnect'); // а вот закрыл страницу — вызов снят сразу
  expect(web.heard('call-cancelled')).toHaveLength(1);
  for (let i = 0; i < 50 && await missed() === before; i += 1) await new Promise((r) => { setTimeout(r, 20); });
  expect(await missed()).toBe(before + 1);
});

test('обрыв в разговоре: вернувшаяся страница занимает своё место, собеседник не «вышел»', async () => {
  const a = open(lawyer), b = open(client);
  await enter(a, 'юрист');
  await enter(b, 'клиент');
  expect(a.heard('user-joined')[0].pair).toBe(b.heard('room-users')[0].pair);
  const back = open(client);
  await enter(back, 'клиент');
  expect(back.heard('room-users')[0]).toMatchObject({ active: true, users: [{ socketId: a.id }] });
  expect(a.heard('user-joined')[1]).toMatchObject({ socketId: back.id, pair: back.heard('room-users')[0].pair });
  expect(a.heard('user-left')).toHaveLength(0);
  const second = open(client); // вторая вкладка место не отнимает, а ждёт
  await new Promise((r) => { setTimeout(r, 2); });
  await enter(second, 'другая вкладка');
  expect(second.heard('room-users')[0].active).toBe(false);
  back.gone('client namespace disconnect');
  await new Promise((r) => { setTimeout(r, 2); });
  expect(second.heard('seat-free')).toHaveLength(1);
  expect(a.heard('user-left')).toHaveLength(0);
});

test('собеседник уже в комнате — не звоним поверх разговора', async () => {
  const caller = open(lawyer), web = open(client);
  await enter(web);
  await caller.do('call-user', about());
  expect(web.heard('incoming-call')).toHaveLength(0);
  expect(pushed).toHaveLength(0);
});

test('вкладка открыта — программа для компьютера молчит; без вкладки звонит сама', async () => {
  const desk = open(client);
  desk.data.desktop = true;
  const caller = open(lawyer);
  await caller.do('call-user', about());
  expect(desk.heard('incoming-call')[0].webOpen).toBe(false);
  await caller.do('call-cancel', about());
  const web = open(client);
  caller._lastCallAt = 0;
  await caller.do('call-user', about());
  expect(desk.heard('incoming-call')[1].webOpen).toBe(true);
  expect(web.heard('incoming-call')[0].webOpen).toBe(true);
});

test('программа подключилась посреди звонка без вкладки — тоже знает, что звонить ей', async () => {
  const caller = open(lawyer);
  await caller.do('call-user', about()); // ни окна, ни соединения: звонит только телефон
  const desk = open(client);
  desk.data.desktop = true; // в настоящем io.use флаг ставится до connection, здесь — сразу после
  await new Promise((r) => { setImmediate(r); });
  expect(desk.heard('incoming-call').at(-1)?.webOpen).toBe(false);
});

test('разговор: таймер юриста встаёт, конец пишет звонок в дело один раз', async () => {
  const matter = await models.Matter.create({ lawyerId: lawyer.id, clientId: client.id, title: 'Аренда', rate: 100000, hoursFrom: 1, hoursTo: 5, status: 'active' });
  const running = await models.TimeEntry.create({ matterId: matter.id, lawyerId: lawyer.id, startedAt: new Date(Date.now() - 600e3) });
  const l = open(lawyer), c = open(client);
  await enter(l); await enter(c);
  const linked = (s, peer) => new Promise((r) => { s.do('peer-connected', { ...about(), peerSocketId: peer.id }, r); });
  expect(await linked(l, c)).toMatchObject({ ok: true });
  await linked(c, l);
  expect((await running.reload()).pausedAt).toBeTruthy();
  await l.do('end-call');
  c.gone('client namespace disconnect'); // второй конец тоже ушёл
  await new Promise((r) => { setTimeout(r, 300); });
  expect(await models.TimeEntry.count({ where: { consultationId: meeting.id } })).toBe(1);
  expect(await models.Notification.count({ where: { userId: lawyer.id, type: 'call_time' } })).toBe(1);
});
