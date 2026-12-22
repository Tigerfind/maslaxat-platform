// elex читает файлы и отвечает по схеме: всё, что раньше уходило в старый движок и кончалось «ИИ сейчас недоступен»
process.env.AI_FREE_LIMIT = '100';
jest.mock('../src/services/ocr', () => ({ ...jest.requireActual('../src/services/ocr'), readImage: jest.fn() }));
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const request = require('supertest');
const app = require('../src/server');
const ocr = require('../src/services/ocr');
const elex = require('../src/services/aiEngine/elex');
const legalAi = require('../src/services/legalAi');
const { resetDb, sequelize, models, makeClient, tokenFor } = require('./helpers');

const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1), Buffer.from([0xff, 0xd9])]);
let server; let asked; let reply; let client;
const say = (elexFrame) => (res) => { res.writeHead(200); res.end(`data: ${JSON.stringify({ elex: elexFrame })}\n\ndata: [DONE]\n\n`); };
const last = () => asked.filter((a) => a.model === 'elex').pop().messages.slice(-1)[0].content; // перевод ответа ходит туда же другой моделью
const tmp = (name, data) => { const file = path.join(os.tmpdir(), `${process.pid}-${name}`); fs.writeFileSync(file, data); return { path: file, name }; };

beforeAll(async () => {
  await resetDb();
  client = await makeClient('elex-files@test.uz');
  await new Promise((done) => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => { asked.push(JSON.parse(body)); reply(res, asked[asked.length - 1]); });
    }).listen(0, '127.0.0.1', done);
  });
});
afterAll(async () => { await new Promise((done) => { server.close(done); }); await sequelize.close(); });
beforeEach(() => {
  asked = []; reply = say({ message: 'Залог 14 700 000 сум.' }); ocr.readImage.mockReset();
  Object.assign(process.env, { AI_ENGINE: 'elex', ELEX_URL: `http://127.0.0.1:${server.address().port}/v1`, ELEX_KEY: 'k' });
});
afterEach(() => { delete process.env.AI_ENGINE; process.env.ELEX_URL = ''; process.env.ELEX_KEY = ''; });

const chat = (fields = {}, files = []) => {
  const r = request(app).post('/api/ai/chat/message').set('Authorization', `Bearer ${tokenFor(client)}`).set('Accept', 'application/x-ndjson').buffer(true)
    .parse((res, done) => { let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => done(null, s)); });
  Object.entries(fields).forEach(([k, v]) => r.field(k, v));
  files.forEach(([data, name]) => r.attach('files', data, name));
  return r.then((res) => JSON.parse(res.body.trim().split('\n').pop()));
};

test('фото: распознанный текст и вопрос уходят в elex, следующий вопрос видит тот же файл', async () => {
  ocr.readImage.mockResolvedValue('ДОГОВОР АРЕНДЫ. Залог 14 700 000 сум возвращается в течение 5 дней');
  const first = await chat({ message: 'Какой залог?', ui: 'ru' }, [[JPG, 'foto.jpg']]);
  expect(first).toMatchObject({ status: 200, body: { message: 'Залог 14 700 000 сум.' } });
  expect(first.body.read).toBeUndefined(); // текст файла наружу не возвращаем
  expect(last()).toContain('Файл «foto.jpg»:\nДОГОВОР АРЕНДЫ. Залог 14 700 000');
  expect(last()).toContain('ВОПРОС:\nКакой залог?');
  await chat({ message: 'А когда вернут?', conversationId: first.body.conversationId });
  expect(last()).toContain('возвращается в течение 5 дней');
  expect(last()).toContain('ВОПРОС:\nА когда вернут?');
  expect((await models.AIMessage.findAll({ where: { conversationId: first.body.conversationId } })).some((m) => JSON.stringify(m).includes('ДОГОВОР АРЕНДЫ'))).toBe(false);
});

test('фото не разобрать — честный ответ про файл, а не «ИИ недоступен»; elex не спрашиваем', async () => {
  ocr.readImage.mockResolvedValue('');
  const out = await chat({ message: 'Что тут?' }, [[JPG, 'муть.jpg']]);
  expect(out.status).toBe(400);
  expect(out.body.error).toMatch(/^Не удалось прочитать «муть\.jpg»/);
  expect(asked).toHaveLength(0);
});

test('файл без слов — вопрос о документе на языке интерфейса; пусто и без файла — 400', async () => {
  expect((await chat({ message: '', ui: 'en' }, [[Buffer.from('Договор аренды, залог 100 сум'), 'd.txt']])).status).toBe(200);
  expect(last()).toContain('What is this document');
  expect((await chat({ message: ' ' })).status).toBe(400);
});

test('длинный файл: в 30 000 знаков elex укладываемся, короткий файл цел, о сокращении сказано на языке хода', async () => {
  const out = await elex.ask({ question: 'What is the deposit?', lang: 'en', files: [tmp('long.txt', 'слово '.repeat(9000)), tmp('short.txt', 'Залог 5 сум. Конец.')] });
  expect(last().length).toBeLessThanOrEqual(30000);
  expect(last().length).toBeGreaterThan(29000);
  expect(last()).toContain('Залог 5 сум. Конец.');
  expect(last()).toContain('Answer in English.');
  expect(out.reply).toMatch(/^Note: «long\.txt» is a long file/);
  const long = await elex.ask({ question: `${'а'.repeat(40000)} Что мне делать?` });
  expect(last().length).toBeLessThanOrEqual(30000);
  expect(last()).toMatch(/Что мне делать\?$/);
  expect(long.reply).toMatch(/^Сообщение очень длинное/);
});

const event = (id, more = {}) => ({ id, kind: 'event', date: '', title: 'Договор', text: 'т', source: 'd.txt', quote: 'Залог 14 700 000 сум', who: '', to: '', due: '', state: '', from: [], ...more });
const full = {
  title: 'Залог', category: 'Гражданское право', summary: 'Вернут.', position: 'strong', positionReason: 'есть договор', risks: [], steps: [], missing: [], questions: [],
  chain: [event('e1')], parties: [{ id: 'p1', kind: 'company', name: 'ООО «Шахар Маркет»', role: 'арендодатель', side: 'theirs', ties: [] }],
  effort: { why: 'мало', stages: [{ name: 'Претензия', hoursFrom: 1, hoursTo: 2 }] },
};
const caseFile = () => tmp('d.txt', 'ООО «Шахар Маркет» и ООО «Нур». Залог 14 700 000 сум.');

test('разбор дела без Studio и Claude: elex отвечает по схеме частями, цитата сверена с файлом, статьи на месте', async () => {
  reply = (res) => say({ message: JSON.stringify(full), sources: [{ ref: 'ст. 327 ГК РУз', title: 'Проценты', excerpt: 'За пользование…', status: 'active' }] })(res);
  const out = await legalAi.analyzeCase({ description: 'Не вернули залог по ст. 327 ГК РУз', files: [{ ...caseFile(), name: 'd.txt' }] });
  expect(asked).toHaveLength(3);
  expect(out.chain[0]).toMatchObject({ proof: 'document', source: { name: 'd.txt' } });
  expect(out.parties[0]).toMatchObject({ name: 'ООО «Шахар Маркет»', seen: true });
  expect(out.effort.stages).toHaveLength(1);
});

test('метка вместо имени: просим ещё раз; осталась и во второй — вместо неё роль, а не чужое имя', async () => {
  const schema = { type: 'object', properties: { summary: { type: 'string' }, parties: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, role: { type: 'string' } } } } } };
  const ask = () => elex.json({ schema, messages: [{ role: 'user', content: 'ООО «Шахар Маркет» против ООО «Нур»' }] });
  const bad = { summary: 'Организация № 1 должна [Организация #2]', parties: [{ name: 'Организация № 1', role: 'арендодатель' }, { name: 'Организация #2', role: 'арендатор' }] };
  let n = 0;
  reply = (res) => say({ message: JSON.stringify((n += 1) === 1 ? bad : { summary: 'Должно ООО «Нур»', parties: [] }) })(res);
  expect((await ask()).data.summary).toBe('Должно ООО «Нур»');
  expect(last()).toContain('вместо имён и названий стоят метки');
  reply = say({ message: JSON.stringify(bad) });
  expect((await ask()).data).toEqual({ summary: 'арендодатель должна арендатор', parties: [{ name: 'арендодатель', role: 'арендодатель' }, { name: 'арендатор', role: 'арендатор' }] });
});

test('вопрос у доски отвечает elex; не по схеме дважды — 503', async () => {
  const item = await models.ClientCase.create({ clientId: client.id, title: 'Залог', analysis: { chain: [{ id: 'e1', title: 'Договор', proof: 'document', from: [] }] } });
  const ask = () => request(app).post(`/api/client/cases/${item.id}/board/ask`).set('Authorization', `Bearer ${tokenFor(client)}`).send({ question: 'На чём держится?' });
  reply = say({ message: '{"text":"На договоре.","refs":["[e1]"]}' });
  expect((await ask()).body).toEqual({ text: 'На договоре.', refs: ['e1'] });
  reply = say({ message: 'не json' });
  expect((await ask()).status).toBe(503);
});

test('таблица Tesseract → строки и уверенность', () => {
  const row = (line, conf, word) => ['5', '1', '1', '1', line, '1', '0', '0', '1', '1', conf, word].join('\t');
  expect(ocr.linesOf(['шапка', row('1', '90', 'Залог'), row('1', '70', '5'), row('2', '80', 'дней'), row('2', '10', ' ')].join('\n'))).toEqual({ text: 'Залог 5\nдней', sure: 80 });
  expect(ocr.linesOf('шапка')).toEqual({ text: '', sure: 0 });
});
