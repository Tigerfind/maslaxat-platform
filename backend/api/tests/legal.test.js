// Юридический ИИ с подставным Claude: поиск в настоящей базе законов, сверка ответа, дела.
const mockCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => jest.fn(() => ({ beta: { messages: { create: mockCreate } } })));

const request = require('supertest');
const app = require('../src/server');
const lawBase = require('../src/services/lawBase');
const legalAi = require('../src/services/legalAi');
const methodBase = require('../src/services/methodBase');
const { hasDate } = require('../src/services/caseChain');
const { lawTest, resetDb, models, tokenFor, makeClient } = require('./helpers');

const says = (body) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: typeof body === 'string' ? body : JSON.stringify(body) }] });
const calls = (name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1', name, input }] });
const DESCRIPTION = 'Меня уволили без приказа и не выплатили зарплату за два месяца.';
const CASE = {
  title: 'Увольнение без приказа', category: 'Трудовое право', summary: 'Увольнение можно оспорить по ст. 161 ТК РУз.',
  position: 'strong', positionReason: 'Приказа нет.',
  risks: [{ level: 'high', title: 'Срок', why: 'Пропуск срока', fix: 'Подать иск', quote: '', refs: ['ст. 9999 ТК РУз'] }],
  steps: [{ what: 'Запросить приказ', where: 'Работодатель', deadline: '' }, { what: 'Иск', where: 'Суд', deadline: '1 месяц' }],
  chain: [
    { id: 'e2', kind: 'event', date: '10.11.2026', title: 'Увольнение', text: 'Не пустили на работу', source: 'рассказ', quote: '', from: [{ id: 'e1', why: 'работал по договору' }, { id: 'нет', why: 'x' }] },
    { id: 'e3', kind: 'missing', date: '', title: 'Приказ об увольнении', text: 'Его не показали', source: '', quote: '', from: [] },
    { id: 'e1', kind: 'event', date: '05.03.2025', title: 'Приняли на работу', text: 'Договор', source: 'договор.txt', quote: 'принят на должность бухгалтера', from: [] },
    { id: 'e4', kind: 'event', date: '', title: 'Долг признан', text: 'Письмо', source: 'договор.txt', quote: 'долг признаём полностью', from: [] },
    { id: 'e5', kind: 'duty', date: '', title: 'Выплатить расчёт', text: 'Зарплата за два месяца', source: 'рассказ', quote: '', who: 'Работодатель', to: 'Работник', due: '10.11.2026', state: 'broken', from: [{ id: 'e2', why: 'день увольнения' }] },
  ],
  missing: ['Трудовой договор'], questions: [],
};

let token;
let stranger;
const api = (method, url, t = token) => request(app)[method](url).set('Authorization', `Bearer ${t}`);
const finished = async (id) => {
  for (let i = 0; i < 100; i += 1) {
    const { body } = await api('get', `/api/client/cases/${id}/analysis`);
    if (body.status !== 'analyzing') return body;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('разбор не закончился');
};

beforeAll(async () => {
  await resetDb();
  await lawBase.ensureLoaded();
  await methodBase.ensureLoaded();
}, 60000);

beforeEach(async () => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  mockCreate.mockReset();
  token = tokenFor(await makeClient(`u${Date.now()}@t.uz`));
  stranger = tokenFor(await makeClient(`s${Date.now()}@t.uz`));
});
afterAll(() => { process.env.ANTHROPIC_API_KEY = ''; });

describe('база законов', () => {
  test('ссылки на статьи: русские, узбекские, законы; чужое право — нет', () => {
    expect(lawBase.extractRefs('По ст. 327 ГК РУз и статье 5 Закона «О защите прав потребителей», MK 161-moddasi, ст. 15 ГК РФ'))
      .toEqual([{ code: 'ГК', num: '327' }, { law: 'О защите прав потребителей', num: '5' }, { code: 'ТК', num: '161' }]);
  });

  lawTest('объём базы открыт без входа', async () => {
    const r = await request(app).get('/api/laws/stats');
    expect(r.status).toBe(200);
    expect(r.body.articles).toBeGreaterThan(0);
  });

  lawTest('поиск открыт без входа и отдаёт текст статьи со ссылкой на lex.uz', async () => {
    const r = await request(app).get('/api/laws/search').query({ q: 'ст. 327 ГК' });
    expect(r.status).toBe(200);
    expect(r.body.laws[0]).toMatchObject({ ref: 'ст. 327 ГК РУз', url: expect.stringContaining('lex.uz') });
    expect((await request(app).get('/api/laws/search')).status).toBe(400);
  });

  lawTest('рассказ житейскими словами приводит к нужному кодексу, узбекский текст — не к случайным статьям', async () => {
    const first = async (q) => (await lawBase.searchStory(q))[0]?.ref;
    expect(await first('дал в долг другу по расписке, он не возвращает')).toBe('ст. 735 ГК РУз');
    expect(await first('украли телефон в автобусе')).toBe('ст. 169 УК РУз');
    expect(await first('хочу развестись с мужем')).toBe('ст. 40 СК РУз');
    expect(await lawBase.searchStory('Мени ишдан бўшатишди, иш ҳақини тўлашмади')).toEqual([]);
  });
});

test('методика: ядро практики и разделы по вопросу', async () => {
  expect(await methodBase.core('06-trudovoe')).toContain('Трудовое право');
  const parts = await methodBase.search('06-trudovoe', 'срок обращения в суд при увольнении');
  expect(parts).toHaveLength(5);
  expect(parts[0].practice).toBe('06-trudovoe');
});

test('дата документа узнаётся в разных записях, чужая — нет', () => {
  for (const text of ['от 05.03.2026 г.', '«5» марта 2026 года', '2026-03-05', '2026 yil 5-mart', '2026 йил 5 март']) expect(hasDate('05.03.2026', text)).toBe(true);
  for (const text of ['15.03.2026', '05.04.2026', '5 мая 2026']) expect(hasDate('05.03.2026', text)).toBe(false);
});

describe('проверка ответа', () => {
  const norms = new Map([['ст. 1 ГК РУз', { text: 'Иск подаётся в течение трёх месяцев, штраф 5 процентов.' }]]);
  const fix = (o) => legalAi.provenFixes([{ ref: 'ст. 1 ГК РУз', claim: 'в течение года', quote: 'в течение трёх месяцев', fix: 'в течение трёх месяцев', ...o }], 'Подайте иск в течение года.', norms);

  test('правка проходит только с дословной цитатой и без новых чисел', () => {
    expect(fix({})).toHaveLength(1);
    expect(fix({ quote: 'в течение шести месяцев' })).toHaveLength(0);
    expect(fix({ fix: 'в течение 90 дней' })).toHaveLength(0);
    expect(fix({ claim: 'нет такого' })).toHaveLength(0);
  });

  lawTest('БРВ → сумы по действующему указу', async () => {
    const brv = await legalAi.currentBrv();
    expect(brv).toBe(440000);
    expect(legalAi.withSums('Штраф 5 БРВ.', brv)).toBe('Штраф 5 БРВ (2 200 000 сум).');
    expect(legalAi.withSums('Штраф 5 БРВ (2 200 000 сум).', brv)).toBe('Штраф 5 БРВ (2 200 000 сум).');
  });
});

describe('чат', () => {
  lawTest('модель получает статью из базы и историю, человек — источники', async () => {
    mockCreate.mockResolvedValueOnce(calls('search_laws', { queries: [], articles: ['ст. 327 ГК'] }))
      .mockResolvedValueOnce(says('Отвечает должник: ст. 327 ГК РУз.\n[КАТЕГОРИЯ: Гражданское право]'))
      .mockResolvedValueOnce(says('Да.'));
    const first = await api('post', '/api/ai/chat/message').send({ message: 'Кто отвечает за долг?' });
    expect(first.body).toMatchObject({ category: 'Гражданское право' });
    expect(first.body.message).not.toContain('КАТЕГОРИЯ');
    expect(first.body.sources[0].ref).toBe('ст. 327 ГК РУз');
    expect(JSON.stringify(mockCreate.mock.calls[1][0].messages)).toContain('ст. 327 ГК РУз');

    await api('post', '/api/ai/chat/message').send({ message: 'Точно?', conversationId: first.body.conversationId });
    // Оценка ответа: только свой ответ, отметка видна в истории
    const rate = (body, id = first.body.conversationId) => api('post', `/api/ai/chat/conversations/${id}/feedback`).send(body);
    expect((await rate({ text: 'чужой текст', helpful: false })).status).toBe(404);
    expect((await rate({ text: first.body.message, helpful: false })).status).toBe(200);
    const history = await api('get', `/api/ai/chat/history/${first.body.conversationId}`);
    expect(history.body.find((m) => m.text === first.body.message).helpful).toBe(false);
    expect((await rate({ text: first.body.message, pinned: true })).body).toMatchObject({ helpful: false, pinned: true });
    expect(mockCreate.mock.calls[2][0].messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
  });
});

describe('дела', () => {
  const create = (description = DESCRIPTION) => api('post', '/api/client/cases/analyze').field('description', description);

  lawTest('создание → разбор → шаги → чат по делу; чужому — 404', async () => {
    mockCreate.mockResolvedValue(says(CASE));
    const made = await create().attach('files', Buffer.from('Трудовой договор от 5 марта 2025 года. Работник принят на должность бухгалтера.'), { filename: 'договор.txt', contentType: 'text/plain' });
    expect(made.status).toBe(201);
    expect(made.body.status).toBe('analyzing');

    const { id } = made.body;
    const ready = await finished(id);
    expect(ready).toMatchObject({ status: 'ready', title: CASE.title });
    expect(ready.analysis.sources.map((s) => [s.ref, !!s.missing])).toEqual([['ст. 161 ТК РУз', false], ['ст. 9999 ТК РУз', true]]);

    // Цепочка: порядок по датам, источник и цитату подтвердил код, выдуманную цитату не показываем
    expect(ready.analysis.chain.map((e) => [e.id, e.proof])).toEqual([['e1', 'document'], ['e4', 'check'], ['e2', 'words'], ['e3', 'missing'], ['e5', 'words']]);
    expect(ready.analysis.chain[0].source.name).toBe('договор.txt');
    expect(ready.analysis.chain[1].quote).toBeUndefined();
    expect(ready.analysis.chain[2].from).toEqual([{ id: 'e1', why: 'работал по договору' }]);
    expect(ready.analysis.chain[4].duty).toEqual({ who: 'Работодатель', to: 'Работник', due: '10.11.2026', state: 'broken' });
    expect(ready.analysis.chain[0].duty).toBeUndefined();

    // То же дело видно в кабинете: документ внутри, в списке — сводка без текстов законов
    expect((await api('get', `/api/client/cases/${id}`)).body.documents).toMatchObject([{ name: 'договор.txt' }]);
    const [listed] = (await api('get', '/api/client/cases')).body.cases;
    expect(listed.analysis).toEqual({ status: 'ready', position: 'strong', highRisks: 1, steps: 2, doneSteps: 0 });

    const steps = (doneSteps) => api('patch', `/api/client/cases/${id}/steps`).send({ doneSteps });
    expect((await steps([1])).body.doneSteps).toEqual([1]);
    expect((await steps([7])).status).toBe(400);

    for (const [method, url] of [['get', '/analysis'], ['patch', '/steps'], ['post', '/chat'], ['post', '/analyze']]) {
      expect((await api(method, `/api/client/cases/${id}${url}`, stranger)).status).toBe(404);
    }

    const { conversationId } = (await api('post', `/api/client/cases/${id}/chat`)).body;
    mockCreate.mockReset().mockResolvedValueOnce(says('Ответ по делу'));
    await api('post', '/api/ai/chat/message').send({ message: 'Что дальше?', conversationId });
    expect(JSON.stringify(mockCreate.mock.calls[0][0].messages[0])).toContain('Трудовой договор');
    expect(mockCreate.mock.calls[0][0].system).toContain('Загрузите:'); // в беседе по делу ИИ просит недостающую бумагу

    // Файл, приложенный в беседе по делу, остаётся в досье
    mockCreate.mockResolvedValueOnce(says('Приказ прочитал'));
    const withFile = await api('post', '/api/ai/chat/message').field('message', 'Вот приказ').field('conversationId', conversationId)
      .attach('files', Buffer.from('Приказ об увольнении от 3 ноября'), 'приказ.txt');
    expect(withFile.body.savedFiles).toBe(1);
    expect((await api('get', `/api/client/cases/${id}`)).body.documents.map((d) => d.name)).toContain('приказ.txt');
  });

  test('своё название дела разбор не меняет, дополнение попадает к ИИ', async () => {
    mockCreate.mockResolvedValueOnce(calls('methodology', { practice: '06-trudovoe', query: 'увольнение без приказа' })).mockResolvedValue(says(CASE));
    const { id } = (await api('post', '/api/client/cases').send({ title: 'Моё дело', description: DESCRIPTION })).body;
    expect((await api('get', `/api/client/cases/${id}/analysis`)).body.status).toBeNull();
    expect((await api('post', `/api/client/cases/${id}/analyze`).send({ extra: 'Нашёл расчётный лист' })).status).toBe(200);
    const ready = await finished(id);
    expect(ready.title).toBe('Моё дело');
    expect(ready.analysis.methods).toEqual(['Трудовое право']);
    expect(JSON.stringify(mockCreate.mock.calls[0][0].messages)).toContain('расчётный лист');
  });

  lawTest('ИИ недоступен: честный статус, статьи из базы, попытки не списаны', async () => {
    process.env.ANTHROPIC_API_KEY = '';
    for (let i = 0; i < 4; i += 1) {
      const made = await create();
      expect(made.status).toBe(201);
      const failed = await finished(made.body.id);
      expect(failed.status).toBe('failed');
      expect(failed.analysis.sources.length).toBeGreaterThan(0);
      expect(failed.analysis.summary).toBeUndefined();
    }
    const chat = await api('post', '/api/ai/chat/message').send({ message: DESCRIPTION });
    expect(chat.body).toMatchObject({ code: 'AI_UNAVAILABLE', sources: expect.arrayContaining([expect.objectContaining({ ref: expect.any(String) })]) });
  });

  test('повторный разбор во время разбора → 409; пустое дело и чужой формат → 400', async () => {
    let finish;
    mockCreate.mockImplementation(() => new Promise((r) => { finish = () => r(says(CASE)); }));
    const { body } = await create();
    expect((await api('post', `/api/client/cases/${body.id}/analyze`)).status).toBe(409);
    for (let i = 0; i < 50 && !finish; i += 1) await new Promise((r) => setTimeout(r, 20));
    mockCreate.mockResolvedValue(says({ issues: [] }));
    finish();
    await finished(body.id);
    expect((await create('мало')).status).toBe(400);
    expect((await api('post', '/api/client/cases/analyze').attach('files', Buffer.from('x'), 'virus.exe')).status).toBe(400);
    expect((await api('post', '/api/client/cases/analyze').attach('files', Buffer.from('не pdf'), 'fake.pdf')).status).toBe(400);
  });
});

test('документ без ИИ: 503, а не выдуманная оценка', async () => {
  process.env.ANTHROPIC_API_KEY = '';
  const up = await api('post', '/api/client/documents/upload').attach('file', Buffer.from('Договор'), { filename: 'd.txt', contentType: 'text/plain' });
  const { id } = up.body.document || up.body;
  expect((await api('post', `/api/client/documents/${id}/ai-check`)).status).toBe(503);
  expect((await models.Document.findByPk(id)).aiAnalysis).toBeFalsy();
});
