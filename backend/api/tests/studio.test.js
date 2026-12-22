// Наш ИИ на Mac Studio: модель подставная, проверяем то, что делает код вокруг неё.
const mockStudio = { aiReady: () => true, lawsReady: () => false, chat: jest.fn(), json: jest.fn(), readScan: jest.fn() };
const mockClaude = jest.fn();
jest.mock('@anthropic-ai/sdk', () => jest.fn(() => ({ beta: { messages: { create: mockClaude } } })));
jest.mock('../src/services/studio', () => ({ ...jest.requireActual('../src/services/studio'), ...mockStudio }));

const request = require('supertest');
const mammoth = require('mammoth');
const fs = require('fs');
const app = require('../src/server');
const lawBase = require('../src/services/lawBase');
const legalAi = require('../src/services/legalAi');
const methodBase = require('../src/services/methodBase');
const { fit } = require('../src/services/studio');
const { inventedSums, inventedTerms, withoutInventedPeople } = require('../src/services/terms');
const { lawTest, resetDb, models, tokenFor, makeClient } = require('./helpers');

const PLAN = { practice: '06-trudovoe', queries: ['увольнение работника'], articles: ['ст. 161 ТК'], category: 'Трудовое право' };
const STORY = 'Я, Каримов Азиз Рустамович, дал в долг 30 000 000 сум 12.03.2026, вернуть обещали через два месяца.';

beforeAll(async () => {
  await resetDb();
  await lawBase.ensureLoaded();
  await methodBase.ensureLoaded();
}, 60000);
beforeEach(() => {
  mockStudio.chat.mockReset();
  mockStudio.json.mockReset().mockImplementation(async ({ schema }) => (schema.properties.practice ? PLAN : { issues: [] }));
});

test('сроки, даты и суммы не из материалов видны, свои — нет', () => {
  expect(inventedTerms('за 1 месяц, 3 месяца и 10 рабочих дней, до 01.01.2027, в ноябре 2026 года', 'три месяца со дня вручения, десяти дней')).toEqual(['1 месяц', '01.01.2027']);
  expect(inventedTerms('до 01.11.2026, 02.11.2026 и 5 мая 2027 года', 'обещали 1 ноября, потом 05.05.2027')).toEqual(['02.11.2026']);
  expect(inventedSums('1. Вернуть сумму 30 000 000 сум и пять миллионов (5 000 000) сумов', 'долг 30 млн сум')).toEqual(['5 000 000 сум']);
});

test('выдуманные имя и телефон становятся пробелами, суммы и настоящие данные остаются', () => {
  expect(withoutInventedPeople('Иванов Иван Иванович, +998 90 123 45 67, 90 123 45 67; Каримову Азизу Рустамовичу, 30 000 000 сум от 12.03.2026, 998 901 112 233 сум', STORY))
    .toBe('[ФИО], [телефон], [телефон]; Каримову Азизу Рустамовичу, 30 000 000 сум от 12.03.2026, 998 901 112 233 сум');
});

test('ответ модели приводится к схеме, чужое значение — ошибка', () => {
  const schema = { type: 'object', properties: { level: { type: 'string', enum: ['high', 'low'] }, refs: { type: 'array', items: { type: 'string' } }, n: { type: 'integer' } } };
  expect(fit({ level: 'HIGH', refs: 'ст. 1 ГК', n: '4,6' }, schema)).toEqual({ level: 'high', refs: ['ст. 1 ГК'], n: 5 });
  expect(() => fit({ level: 'средний', n: 1 }, schema)).toThrow('level');
  // необязательное поле с перечнем: чужое значение — пусто, разбор не падает
  const duty = { type: 'object', properties: { state: { type: 'string', enum: ['open', 'done', 'broken', ''] } } };
  expect(fit({ state: 'ждёт' }, duty)).toEqual({ state: '' });
  expect(fit({ state: 'DONE' }, duty)).toEqual({ state: 'done' });
  expect(fit({}, duty)).toEqual({ state: '' });
  expect(fit({ state: '' }, duty)).toEqual({ state: '' });
});

test('выдуманный срок: модель переспрашивают, а если остался — человека предупреждают', async () => {
  mockStudio.chat.mockResolvedValue('Подайте жалобу за 47 дней (ст. 161 ТК РУз).');
  const { reply, sources } = await legalAi.ask({ question: 'Меня уволили без приказа, что делать?' });
  expect(mockStudio.chat).toHaveBeenCalledTimes(2);
  expect(reply).toContain('«47 дней» в статьях не подтвердилось');
  expect(sources[0].ref).toBe('ст. 161 ТК РУз');
});

lawTest('найденные статьи уходят на экран раньше, чем модель составила план', async () => {
  const seen = [];
  mockStudio.json.mockImplementation(async ({ schema }) => {
    if (!schema.properties.practice) return { issues: [] };
    await new Promise((r) => setTimeout(r, 300)); // модель думает над планом
    seen.push('plan');
    return PLAN;
  });
  mockStudio.chat.mockResolvedValue('Увольнение без приказа незаконно (ст. 161 ТК РУз).');
  await legalAi.ask({ question: 'Меня уволили без приказа, что делать?', onStage: (stage, data) => data?.sources && seen.push(data.sources) });
  expect(seen[0]).not.toBe('plan');
  expect(seen[0][0]).toMatchObject({ ref: expect.stringMatching(/^ст\. /), title: expect.any(String), text: expect.any(String) });
  expect(seen[seen.length - 1]).not.toBe('plan'); // после плана приходит итоговый список
});

test('сокращение закона раскрывается, и статья попадает в источники', async () => {
  mockStudio.chat.mockResolvedValue('Верните телефон (ст. 13 ЗоЗПП).');
  const { reply, sources } = await legalAi.ask({ question: 'Магазин не возвращает деньги за телефон' });
  expect(reply).toContain('ст. 13 Закона «О защите прав потребителей»');
  expect(sources[0].ref).toMatch(/^ст. 13 .*О защите прав потребителей/);
});

test('новая манера ответа включается переменной, без неё — прежняя', async () => {
  mockStudio.chat.mockResolvedValue('Можно ли уволить в отпуске?\n\nДа.');
  expect((await legalAi.ask({ question: 'Можно ли уволить в отпуске?' })).reply).toBe('Да.'); // переписанный вопрос срезается
  const asked = async () => { await legalAi.ask({ question: 'Можно ли уволить в отпуске?' }); return mockStudio.chat.mock.calls.pop()[0]; };
  expect((await asked()).messages.pop().content).not.toContain('Радар');
  process.env.AI_ANSWER_VOICE = '1';
  const on = await asked();
  delete process.env.AI_ANSWER_VOICE;
  expect(on.messages.pop().content).toContain('**Радар:**');
  expect(on.maxTokens).toBe(2000);
});

test('язык вопроса: узбекский русскими буквами узнаётся, русский — нет', () => {
  expect(legalAi.langOf('таможня га махсулот олиб кирмокчи болсам нма клшм керак')).toBe('uzc');
  expect(legalAi.langOf('Мени ишдан бўшатишди')).toBe('uzc');
  expect(legalAi.langOf('Меня уволили, что делать и куда идти? Нужен совет')).toBe('ru');
  expect(legalAi.langOf('what shall i do first when i hit another car')).toBe('en');
});

test('узбекский ответ: ссылки переживают перевод', async () => {
  mockStudio.chat.mockResolvedValueOnce('Увольнение незаконно (ст. 161 ТК РУз).').mockResolvedValueOnce("Ishdan bo'shatish noqonuniy ([[1]]).");
  const stages = [];
  expect((await legalAi.ask({ question: "Meni ishdan haydashdi, nima qilaman?", onStage: (stage) => stages.push(stage) })).reply).toBe("Ishdan bo'shatish noqonuniy (ст. 161 ТК РУз).");
  expect(stages).toEqual(['search', 'search', 'write', 'check', 'translate']);
});

test('с ключом Claude перевод делает он; при его сбое — наша модель', async () => {
  process.env.ANTHROPIC_API_KEY = 'test-key';
  try {
    mockStudio.chat.mockResolvedValueOnce('Увольнение незаконно (ст. 161 ТК РУз).');
    mockClaude.mockResolvedValueOnce({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ишдан бўшатиш ноқонуний ([[1]]).' }] });
    expect((await legalAi.ask({ question: 'Мени ишдан ҳайдашди, нима қиламан?' })).reply).toBe('Ишдан бўшатиш ноқонуний (ст. 161 ТК РУз).');
    expect(mockClaude.mock.calls[0][0].messages[0].content).not.toContain('ҳайдашди'); // вопрос человека наружу не уходит

    mockStudio.chat.mockReset().mockResolvedValueOnce('Увольнение незаконно (ст. 161 ТК РУз).').mockResolvedValueOnce("Noqonuniy ([[1]]).");
    mockClaude.mockRejectedValueOnce(new Error('нет сети'));
    expect((await legalAi.ask({ question: "Meni ishdan haydashdi, nima qilaman?" })).reply).toBe('Noqonuniy (ст. 161 ТК РУз).');
  } finally { process.env.ANTHROPIC_API_KEY = ''; }
});

test('черновик → правка человека → файл Word в документах; чужое дело — 404', async () => {
  const client = await makeClient('draft@t.uz');
  const post = (url, body) => request(app).post(url).set('Authorization', `Bearer ${tokenFor(client)}`).send(body);
  mockStudio.chat.mockResolvedValue('> Кому: [ФИО должника]\n>\n# Претензия\nВерните 30 000 000 сум за 47 дней.\nИванов Иван Иванович');
  const { body: draft } = await post('/api/drafts', { kind: 'claim', story: STORY }).expect(200);
  expect(draft.title).toBe('Претензия');
  expect(draft.body).toBe('> Кому: [ФИО должника]\n# Претензия\nВерните 30 000 000 сум за 47 дней.\n[ФИО]');
  expect(draft.warnings).toEqual(['47 дней']);

  const { body: saved } = await post('/api/drafts/docx', { kind: 'claim', title: draft.title, body: draft.body.replace('[ФИО должника]', 'Али <Валиев> & Ко') }).expect(201);
  const document = await models.Document.findByPk(saved.id);
  const { value } = await mammoth.extractRawText({ path: document.path });
  fs.unlinkSync(document.path);
  expect(value).toContain('Кому: Али <Валиев> & Ко');
  expect(value).toContain('____________ (ФИО)');
  expect(document.name).toBe('Претензия.docx');

  await post('/api/drafts', { kind: 'constructor', story: STORY }).expect(400);
  const other = await models.ClientCase.create({ clientId: (await makeClient('other@t.uz')).id, title: 'Чужое', status: 'draft' });
  await post('/api/drafts/docx', { caseId: other.id, title: 'x', body: 'текст документа длиннее двадцати' }).expect(404);
});
