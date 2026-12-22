jest.setTimeout(120000);
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const app = require('../src/server');
const { initSignaling } = require('../src/socket/signaling');
const { resetDb, models, tokenFor, makeClient, makeLawyer } = require('./helpers');

// Посторонний клиент и посторонний юрист знают настоящие id чужого дела и стучатся по каждому пути.
// У каждого пути чтения есть хозяин, который его открывает: иначе опечатка в адресе сошла бы за защиту.
const M = models;
let who; let id; const SECRET = 'СЕКРЕТ-9271';
const call = (user, method, url, body) => request(app)[method](url).set('Authorization', `Bearer ${tokenFor(user)}`).send(body);

beforeAll(async () => {
  Object.assign(process.env, { STT_URL: 'http://stt.invalid', STT_KEY: 'x' }); // иначе «не подключено» ответит раньше проверки доступа
  await resetDb();
  const client = await makeClient('fa-client@test.uz');
  const { user: lawyer } = await makeLawyer('fa-lawyer@test.uz');
  who = { client, lawyer, otherClient: await makeClient('fa-other@test.uz'), otherLawyer: (await makeLawyer('fa-other-l@test.uz')).user };
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fa-')), 'd.txt');
  fs.writeFileSync(file, SECRET);
  const item = await M.ClientCase.create({ clientId: client.id, title: SECRET, status: 'in_progress', analysis: { chain: [{ id: 'e1', title: SECRET, from: [] }] } });
  const cons = await M.Consultation.create({
    clientId: client.id, lawyerId: lawyer.id, clientCaseId: item.id, question: SECRET, type: 'video', meetingProvider: 'webrtc', status: 'accepted', price: 1000,
    scheduledStartAt: new Date(Date.now() + 86400000), scheduledEndAt: new Date(Date.now() + 90000000),
  });
  const matter = await M.Matter.create({ lawyerId: lawyer.id, clientId: client.id, clientCaseId: item.id, title: SECRET, rate: 100000, hoursFrom: 1, hoursTo: 5, status: 'active', acceptedAt: new Date(), caseSharedAt: new Date(), board: { sheets: [{ id: 'u1', title: SECRET, kind: 'event' }], links: [] } });
  const doc = await M.Document.create({ userId: client.id, name: 'd.txt', type: 'TXT', size: 9, path: file, clientCaseId: item.id });
  const caseDoc = await M.CaseDocument.create({ consultationId: cons.id, uploaderId: client.id, name: 'd.txt', path: file, size: 9 });
  await M.Message.create({ consultationId: cons.id, senderId: client.id, text: SECRET });
  await M.CallTranscript.create({ consultationId: cons.id, status: 'ready', askedBy: lawyer.id, segments: [{ role: 'client', at: 0, text: SECRET }] });
  const deadline = await M.CaseDeadline.create({ clientCaseId: item.id, title: SECRET, dueAt: new Date(Date.now() + 86400000), timezone: 'Asia/Tashkent' });
  const invoice = await M.Invoice.create({ matterId: matter.id, minutes: 60, rate: 100000, amount: 100000, lines: [] });
  const entry = await M.TimeEntry.create({ matterId: matter.id, lawyerId: lawyer.id, startedAt: new Date(), minutes: 10, note: SECRET });
  const sheet = await M.SheetRequest.create({ matterId: matter.id, lawyerId: lawyer.id, clientId: client.id, templateId: doc.id, title: SECRET, body: '[ФИО]' });
  const payment = await M.Payment.create({ consultationId: cons.id, userId: client.id, amount: 1000, currency: 'UZS', provider: 'payme', status: 'pending' });
  const chat = await M.AIConversation.create({ userId: client.id, title: SECRET });
  await M.AIMessage.create({ conversationId: chat.id, isUser: false, text: SECRET });
  const verif = await M.LawyerDocument.create({ userId: lawyer.id, type: 'id', name: 'd.txt', path: file, size: 9 });
  const notice = await M.Notification.create({ userId: client.id, type: 'chat_message', title: SECRET, message: SECRET });
  id = Object.fromEntries(Object.entries({ item, cons, matter, doc, caseDoc, deadline, invoice, entry, sheet, payment, chat, verif, notice, client }).map(([k, v]) => [k, v.id]));
});

const READ = [ // хозяин, путь
  ['client', () => `/api/client/cases/${id.item}`], ['client', () => `/api/client/cases/${id.item}/events`],
  ['client', () => `/api/client/cases/${id.item}/analysis`], ['client', () => `/api/client/cases/${id.item}/chain.pdf`],
  ['client', () => `/api/documents/${id.doc}/download`], ['client', () => `/api/documents/${id.doc}/ai-check/progress`],
  ['client', () => `/api/consultations/${id.cons}`], ['lawyer', () => `/api/consultations/${id.cons}`],
  ['client', () => `/api/consultations/${id.cons}/documents`], ['lawyer', () => `/api/consultations/${id.cons}/documents/${id.caseDoc}/download`],
  ['client', () => `/api/consultations/${id.cons}/transcript`], ['lawyer', () => `/api/lawyer/consultations/${id.cons}`],
  ['client', () => `/api/chat/${id.cons}/messages`], ['client', () => `/api/chat/${id.cons}/unread`],
  ['client', () => `/api/video/consultation/${id.cons}`],
  ['lawyer', () => `/api/matters/${id.matter}/case`], ['lawyer', () => `/api/matters/${id.matter}/board`], ['lawyer', () => `/api/matters/${id.matter}/board.pdf`],
  ['lawyer', () => `/api/matters/${id.matter}/case/chain.pdf`], ['lawyer', () => `/api/matters/${id.matter}/case/documents/${id.doc}`],
  ['client', () => `/api/matters/invoices/${id.invoice}`], ['lawyer', () => `/api/matters/clients/${id.client}/report`],
  ['client', () => `/api/ai/chat/history/${id.chat}`], ['client', () => `/api/payments/${id.payment}/status`], ['client', () => `/api/payments/${id.payment}/receipt`],
  ['lawyer', () => `/api/lawyer/verification-documents/${id.verif}/download`],
];
const writes = () => [
  ['patch', () => `/api/client/cases/${id.item}`, { title: 'взлом' }], ['patch', () => `/api/client/cases/${id.item}/archive`],
  ['put', () => `/api/client/cases/${id.item}/documents/${id.doc}`], ['put', () => `/api/client/cases/${id.item}/consultations/${id.cons}`],
  ['delete', () => `/api/client/cases/${id.item}/documents/${id.doc}`], ['post', () => `/api/client/cases/${id.item}/steps-done`, { title: 'x' }],
  ['post', () => `/api/client/cases/${id.item}/deadlines`, { title: 'x', dueAt: new Date(Date.now() + 1e8).toISOString() }],
  ['patch', () => `/api/client/cases/${id.item}/deadlines/${id.deadline}`, { title: 'x' }], ['delete', () => `/api/client/cases/${id.item}/deadlines/${id.deadline}`],
  ['post', () => `/api/client/cases/${id.item}/analyze`], ['patch', () => `/api/client/cases/${id.item}/steps`, {}], ['put', () => `/api/client/cases/${id.item}/board`, { rev: 0, sheets: [] }],
  ['post', () => `/api/client/cases/${id.item}/board/ask`, { from: 'e1', to: 'e1' }], ['post', () => `/api/client/cases/${id.item}/chat`],
  ['patch', () => `/api/documents/${id.doc}/rename`, { name: 'x' }], ['patch', () => `/api/documents/${id.doc}/archive`, { archived: true }], ['patch', () => `/api/documents/${id.doc}/case`, { caseId: null }],
  ['post', () => `/api/documents/${id.doc}/template`], ['post', () => `/api/documents/${id.doc}/template/fill`, { values: {} }], ['post', () => `/api/documents/${id.doc}/ai-check`], ['delete', () => `/api/documents/${id.doc}`],
  ['post', () => `/api/chat/${id.cons}/messages`, { text: 'x' }],
  ['patch', () => `/api/consultations/${id.cons}/status`, { status: 'cancelled' }], ['patch', () => `/api/consultations/${id.cons}/archive`, { archived: true }], ['post', () => `/api/consultations/${id.cons}/join`],
  ['patch', () => `/api/consultations/${id.cons}/summary`, { summary: 'x' }], ['patch', () => `/api/consultations/${id.cons}/reschedule`, { preferredDate: '2030-01-01', preferredTime: '10:00' }],
  ['post', () => `/api/consultations/${id.cons}/cancel`, { reason: 'x' }], ['post', () => `/api/consultations/${id.cons}/complete`],
  ['post', () => `/api/consultations/${id.cons}/documents`], ['delete', () => `/api/consultations/${id.cons}/documents/${id.caseDoc}`], ['post', () => `/api/consultations/${id.cons}/documents/${id.caseDoc}/ai-analysis`],
  ['post', () => `/api/consultations/${id.cons}/transcript/ask`], ['post', () => `/api/consultations/${id.cons}/transcript/answer`, { yes: true }], ['post', () => `/api/consultations/${id.cons}/transcript/stop`],
  ['post', () => `/api/consultations/${id.cons}/transcript/retry`], ['delete', () => `/api/consultations/${id.cons}/transcript`],
  ['post', () => `/api/video/consultation/${id.cons}/start`], ['post', () => `/api/video/consultation/${id.cons}/end`], ['post', () => `/api/video/consultation/${id.cons}/extend`, { minutes: 30 }],
  ['get', () => `/api/zoom/consultations/${id.cons}/preflight`], ['post', () => `/api/zoom/consultations/${id.cons}/access`], ['post', () => `/api/zoom/consultations/${id.cons}/sdk-access`],
  ...['accept', 'decline', 'share', 'nudge-case', 'outcome/answer', 'outcome', 'stage', 'close', 'start', 'pause', 'resume', 'stop', 'limit', 'limit/accept', 'limit/decline', 'invoices', 'board/import', 'board/ask', 'case/board/ask']
    .map((p) => ['post', () => `/api/matters/${id.matter}/${p}`, { outcome: 'won', stage: 'first', hoursTo: 9, reason: 'причина' }]),
  ['post', () => `/api/matters/${id.matter}/deadlines`, { title: 'x', dueAt: new Date(Date.now() + 1e8).toISOString() }],
  ['post', () => `/api/matters/${id.matter}/entries`, { minutes: 5, startedAt: new Date().toISOString() }],
  ['put', () => `/api/matters/${id.matter}/board`, { rev: 0, sheets: [] }], ['put', () => `/api/matters/${id.matter}/case/board`, { rev: 0, sheets: [] }],
  ['post', () => `/api/matters/${id.matter}/sheets`, { templateId: id.doc }], ['delete', () => `/api/matters/${id.matter}/deadlines/${id.deadline}`],
  ['post', () => `/api/matters/${id.matter}/entries/${id.entry}/report`, { off: true }], ['delete', () => `/api/matters/${id.matter}/entries/${id.entry}`],
  ['post', () => `/api/matters/sheets/${id.sheet}/fill`, { values: { ФИО: 'x' } }], ['post', () => `/api/matters/sheets/${id.sheet}/remind`],
  ['post', () => `/api/matters/invoices/${id.invoice}/dispute`, { reason: 'не согласен' }], ['post', () => `/api/matters/invoices/${id.invoice}/cancel`], ['post', () => `/api/matters/invoices/${id.invoice}/pay`],
  ['post', () => `/api/matters/clients/${id.client}/report/send`, {}], ['post', () => `/api/matters/clients/${id.client}/remind-payment`],
  ['post', () => '/api/matters', { consultationId: id.cons, title: 'x', rate: 100000, hoursFrom: 1, hoursTo: 2 }], ['post', () => '/api/matters/ask', { consultationId: id.cons }],
  ['delete', () => `/api/ai/chat/conversations/${id.chat}`], ['post', () => `/api/ai/chat/conversations/${id.chat}/feedback`, { text: SECRET, helpful: true }],
  ['post', () => '/api/payments/simulate', { consultationId: id.cons }],
  ...['accept', 'reject'].map((p) => ['post', () => `/api/lawyer/consultation-requests/${id.cons}/${p}`, { reason: 'x' }]),
  ...['confirm', 'reject', 'start', 'end'].map((p) => ['post', () => `/api/lawyer/consultations/${id.cons}/${p}`, { reason: 'x', notes: 'x' }]),
  ['put', () => `/api/lawyer/consultations/${id.cons}/note`, { note: 'x' }], ['delete', () => `/api/lawyer/verification-documents/${id.verif}`],
  ['patch', () => `/api/notifications/${id.notice}/read`],
];
const text = (res) => (Buffer.isBuffer(res.body) ? res.body.toString() : res.text || JSON.stringify(res.body));

test('чтение: хозяин открывает, посторонние клиент и юрист — нет', async () => {
  const bad = [];
  for (const [owner, url] of READ) {
    const own = await call(who[owner], 'get', url());
    if (own.status !== 200) bad.push(`хозяин ${owner} ${url()} → ${own.status}`);
    if (/"path":/.test(own.text || '')) bad.push(`путь на диске виден: ${url()}`);
    for (const stranger of ['otherClient', 'otherLawyer']) {
      const res = await call(who[stranger], 'get', url());
      if (![403, 404].includes(res.status) || text(res).includes(SECRET)) bad.push(`${stranger} ${url()} → ${res.status}`);
    }
  }
  expect(bad).toEqual([]);
});

test('изменение: посторонние получают отказ, данные не тронуты', async () => {
  const snapshot = async () => JSON.stringify(await Promise.all(['ClientCase', 'Consultation', 'Matter', 'Document', 'CaseDocument', 'Message', 'CallTranscript', 'CaseDeadline', 'Invoice', 'TimeEntry', 'SheetRequest', 'Payment', 'AIConversation', 'LawyerDocument', 'Notification']
    .map((name) => M[name].findAll({ raw: true, order: [['id', 'ASC']] }))));
  const before = await snapshot();
  const bad = [];
  for (const [method, url, body] of writes()) {
    for (const stranger of ['otherClient', 'otherLawyer']) {
      const res = await call(who[stranger], method, url(), body);
      // напоминание об оплате ищет счета у самого юриста: у постороннего их нет — 409; без ключей Zoom отвечает 503 всем
      const closed = [403, 404].includes(res.status) || (res.status === 409 && url().endsWith('/remind-payment')) || res.body.code === 'ZOOM_SDK_UNAVAILABLE';
      if (!closed || /Endpoint not found/.test(text(res)) || text(res).includes(SECRET)) bad.push(`${stranger} ${method} ${url()} → ${res.status} ${text(res).slice(0, 90)}`);
    }
  }
  expect(bad).toEqual([]);
  expect(await snapshot()).toBe(before);
});

test('списки постороннего не содержат чужого', async () => {
  for (const [user, urls] of [['otherClient', ['/api/client/cases', '/api/documents', '/api/consultations', '/api/client/deadlines', '/api/client/messages', '/api/matters', '/api/matters/sheets', '/api/ai/chat/conversations', '/api/payments/my', '/api/notifications']],
    ['otherLawyer', ['/api/lawyer/consultation-requests', '/api/lawyer/consultations/pending', '/api/matters', '/api/matters/deadlines', '/api/matters/clients/overview', '/api/matters/sheets', '/api/consultations', '/api/notifications']]]) {
    for (const url of urls) {
      const res = await call(who[user], 'get', url);
      expect([url, res.status, res.text.includes(SECRET)]).toEqual([url, 200, false]);
    }
  }
});

test('файл дела не открывается по прямой ссылке /uploads, даже названный как аватар', async () => {
  for (const [url, model, name] of [['/api/documents/upload', M.Document, 'avatar-1.txt'], [`/api/consultations/${id.cons}/documents`, M.CaseDocument, 'avatar-2.txt']]) {
    const up = await request(app).post(url).set('Authorization', `Bearer ${tokenFor(who.client)}`).attach('file', Buffer.from(SECRET), { filename: name, contentType: 'text/plain' });
    expect([url, up.status]).toEqual([url, 201]);
    const { path: file } = await model.findOne({ where: { name } });
    expect(fs.readFileSync(file, 'utf8')).toBe(SECRET); // файл на месте: отказ ниже — не «нет такого файла»
    const link = `/uploads/${path.basename(file)}`;
    for (const l of [link, link.replace('/uploads/', '/uploads/./'), link.replace('/uploads/', '/uploads//')]) {
      const res = await request(app).get(l);
      expect([l, res.status, text(res).includes(SECRET)]).toEqual([l, 403, false]);
    }
    fs.unlinkSync(file);
  }
});

test('сокет: посторонний не входит в комнату чужого чата, участник входит', async () => {
  let connect;
  initSignaling({ use() {}, on: (_, fn) => { connect = fn; }, emit() {}, to: () => ({ emit() {} }), in: () => ({ emit() {}, fetchSockets: async () => [] }) });
  const enter = async (user) => {
    const on = {}; const rooms = []; const errors = [];
    connect({ id: user.id, userId: user.id, userName: user.name, userRole: user.role, data: { userId: user.id, role: user.role }, handshake: { headers: {} },
      join: (r) => rooms.push(r), leave() {}, on: (e, fn) => { on[e] = fn; }, emit: (e, d) => { if (e === 'error') errors.push(d.message); }, to: () => ({ emit() {} }) });
    await on['join-chat']({ consultationId: id.cons });
    return { chat: rooms.includes(`chat:${id.cons}`), errors };
  };
  expect(await enter(who.client)).toEqual({ chat: true, errors: [] });
  for (const stranger of [who.otherClient, who.otherLawyer]) expect(await enter(stranger)).toEqual({ chat: false, errors: ['Access denied'] });
});

test('юрист после закрытия дела не забирает свежий разбор клиента на свою доску', async () => {
  const take = () => call(who.lawyer, 'post', `/api/matters/${id.matter}/board/import`);
  expect((await take()).status).toBe(200);
  expect((await call(who.client, 'post', `/api/matters/${id.matter}/close`)).status).toBe(200);
  await M.ClientCase.update({ analysis: { chain: [{ id: 'e2', title: 'НОВОЕ ПОСЛЕ ЗАКРЫТИЯ', from: [] }] } }, { where: { id: id.item } });
  const after = await take();
  expect(after.status).toBe(409);
  expect(after.text).not.toContain('НОВОЕ');
  for (const url of [`/api/matters/${id.matter}/case`, `/api/matters/${id.matter}/case/documents/${id.doc}`]) expect((await call(who.lawyer, 'get', url)).status).toBe(404);
});
