const request = require('supertest');
const app = require('../src/server');
const { resetDb, makeClient, tokenFor } = require('./helpers');
const { cleanBlocks, engineName } = require('../src/services/aiEngine');

beforeAll(resetDb);
afterEach(() => { delete process.env.AI_ENGINE; process.env.NODE_ENV = 'test'; });

test('cleanBlocks: неизвестное отбрасывает, битое убирает, пустое — null', () => {
  expect(cleanBlocks({
    verdict: ' Да. ', html: '<script>', risks: [{ level: 'ужас', what: 'срок', evil: 1 }, { threat: 'без what' }, null],
    steps: 'сломано', deadlines: [{ date: 'завтра', what: 'x' }, { date: '2026-12-30', what: 'иск' }],
    clarify: { question: 'Был приказ?', options: ['Да'] }, lawyer: { reason: 'Срок короткий', phone: '+998' },
  })).toEqual({
    verdict: 'Да.', risks: [{ level: 'medium', what: 'срок' }],
    deadlines: [{ date: '2026-12-30', what: 'иск' }], lawyer: { reason: 'Срок короткий' },
  });
  expect(cleanBlocks({ foo: 1 })).toBeNull();
  expect(cleanBlocks('текст')).toBeNull();
});

test('движок: по умолчанию current, mock в production не включается, незнакомое имя — current', () => {
  expect(engineName()).toBe('current');
  process.env.AI_ENGINE = 'нет такого';
  expect(engineName()).toBe('current');
  process.env.AI_ENGINE = 'mock';
  expect(engineName()).toBe('mock');
  process.env.NODE_ENV = 'production';
  expect(engineName()).toBe('current');
});

test('mock: ячейки приходят в ответе и остаются в истории; elex без ключа честно отвечает 503', async () => {
  const client = await makeClient('ai-engine@test.uz');
  const ask = (message) => request(app).post('/api/ai/chat/message').set('Authorization', `Bearer ${tokenFor(client)}`).send({ message });
  process.env.AI_ENGINE = 'mock';
  const full = await ask('Меня уволили');
  expect(full.status).toBe(200);
  expect(full.body.engine).toBeUndefined(); // название движка — внутреннее, наружу не отдаём
  expect(full.body.blocks.lang).toBe('ru');
  expect(full.body.blocks.deadlines[0].date).toBe('2026-12-30');
  expect((await ask('уточни')).body.blocks.clarify.options).toHaveLength(4);
  const history = await request(app).get(`/api/ai/chat/history/${full.body.conversationId}`).set('Authorization', `Bearer ${tokenFor(client)}`);
  expect(history.body.find((m) => !m.isUser).blocks.lawyer.specialization).toBe('Трудовое право');
  // ход работы остаётся в истории: этапы с отметками времени, первый — чтение вопроса
  const { trace } = history.body.find((m) => !m.isUser).blocks;
  expect(trace.log[0]).toEqual({ stage: 'read', t: 0 });
  expect(trace.end).toBeGreaterThanOrEqual(0);
  process.env.AI_ENGINE = 'elex';
  const elex = await ask('Вопрос');
  expect(elex.status).toBe(503);
  expect(elex.body.code).toBe('AI_UNAVAILABLE');
});

test('уточняющий вопрос из последней строки ответа становится ячейкой, строка не по форме остаётся в тексте', () => {
  const { clarifyFromText } = require('../src/services/aiEngine');
  const ok = clarifyFromText('Скорее всего, незаконно.\n\n**Что делать:**\n1. Подайте иск.\n\nУточните: по какому основанию вас уволили? | Сокращение штата | Нарушение дисциплины | Не знаю');
  expect(ok.clarify).toEqual({ question: 'По какому основанию вас уволили?', options: ['Сокращение штата', 'Нарушение дисциплины', 'Не знаю'] });
  expect(ok.text.endsWith('1. Подайте иск.')).toBe(true);
  const one = 'Ответ.\nУточните: когда вас уволили?';
  expect(clarifyFromText(one)).toEqual({ text: one, clarify: null });
  expect(clarifyFromText('Ответ без вопроса.').clarify).toBeNull();
});

describe('elex', () => {
  const elex = require('../src/services/aiEngine/elex');
  const http = require('http');
  let server; let seen; let reply;
  beforeAll((done) => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => { body += d; });
      req.on('end', () => { seen = { url: req.url, auth: req.headers.authorization, body: JSON.parse(body) }; reply(res); });
    }).listen(0, '127.0.0.1', done);
  });
  afterAll((done) => { server.close(done); });
  beforeEach(() => { process.env.ELEX_URL = `http://127.0.0.1:${server.address().port}/v1/`; process.env.ELEX_KEY = 'test-key'; });
  afterEach(() => { delete process.env.ELEX_URL; delete process.env.ELEX_KEY; });
  const frames = (...list) => (res) => { res.writeHead(200); res.end(`${list.map((f) => `data: ${JSON.stringify(f)}\n\n`).join('')}data: [DONE]\n\n`); };

  test('черновик идёт на экран, сверенный ответ, нормы и уточнение — в ответ', async () => {
    const clarify = { question: 'Был приказ?', options: ['Да', 'Нет'] };
    reply = frames(
      { choices: [{ delta: {} }], elex: { phase: 'Ищу нормы' } }, { choices: [{ delta: {} }], elex: { document_start: { kind: 'claim', label: 'Претензия' } } }, { choices: [{ delta: {} }], elex: { draft: 'Черно' } }, { choices: [{ delta: {} }], elex: { draft: 'вик' } },
      { choices: [{ delta: { content: 'Ответ. Был приказ?' } }], elex: { message: 'Ответ.', clarify, sources: [{ ref: 'ст. 1 ТК РУз', title: 'Т', excerpt: 'Текст', url: 'https://lex.uz/', status: 'repealed' }] } },
      { choices: [], usage: {} },
    );
    const stages = []; const docs = [];
    const history = [{ role: 'user', content: 'А' }, { role: 'assistant', content: 'Б' }];
    const out = await elex.ask({ question: 'Вопрос', history, onStage: (s, d) => { if (d?.doc) docs.push(d.doc); else stages.push([s, d?.delta]); } });
    expect(docs).toEqual([{ kind: 'claim', label: 'Претензия' }]);
    expect(seen).toEqual({ url: '/v1/chat/completions', auth: 'Bearer test-key', body: { model: 'elex', stream: true, messages: [...history, { role: 'user', content: 'Вопрос' }] } });
    expect(stages).toEqual([['search', undefined], ['write', 'Черно'], ['write', 'вик']]);
    // правка готового документа: экран пишет «Исправляю», а не «Готовлю»
    reply = frames({ elex: { document_start: { kind: 'claim', label: 'Претензия', edit: true } } }, { elex: { message: 'Готово.' } });
    docs.length = 0;
    await elex.ask({ question: 'Что в нём не так? — Длинно', onStage: (s, d) => d?.doc && docs.push(d.doc) });
    expect(docs).toEqual([{ kind: 'claim', label: 'Претензия', edit: true }]);
    // читатель по роли: юрист → lawyer, клиент и гость → citizen, админ — без поля
    for (const [role, reader] of [['lawyer', 'lawyer'], ['client', 'citizen'], ['guest', 'citizen'], ['admin', undefined]]) {
      await elex.ask({ question: 'Вопрос', role });
      expect(seen.body.elex?.reader).toBe(reader);
    }
    // язык хода уходит в elex его кодами
    await elex.ask({ question: 'What u mean ?', role: 'client', lang: 'en' });
    expect(seen.body.elex).toEqual({ reader: 'citizen', lang: 'en' });
    expect(out).toEqual({ reply: 'Ответ.', category: null, blocks: { clarify }, sources: [{ ref: 'ст. 1 ТК РУз', title: 'Т', text: 'Текст', url: 'https://lex.uz/', active: false, translated: false }] });
  });

  test('next и understood: понятое приходит до текста, не сдвигая этап, и остаётся в ответе; без полей всё как раньше', async () => {
    reply = frames({ elex: { phase: 'Ищу нормы' } }, { elex: { understood: ' Муж не платит алименты ' } }, { elex: { understood: null } }, { elex: { message: 'Ответ.', next: 'Составь заявление' } });
    const stages = [];
    const out = await elex.ask({ question: 'эрим алимент туламайди', onStage: (s, d) => stages.push([s, d.understood]) });
    expect(stages).toEqual([['search', undefined], ['search', 'Муж не платит алименты']]);
    expect(cleanBlocks(out.blocks)).toEqual({ understood: 'Муж не платит алименты', next: 'Составь заявление' });
    reply = frames({ elex: { message: 'Ответ.', next: null } });
    expect((await elex.ask({ question: 'Вопрос' })).blocks).toBeUndefined();
  });

  test('отказ шлюза, ошибка в потоке и обрыв — 503, а не пустой ответ', async () => {
    for (const answer of [(res) => { res.writeHead(404); res.end('404 Not Found'); }, frames({ error: { code: 'backend-down' } }), frames({ choices: [{ delta: {} }], elex: { draft: 'Нача' } })]) {
      reply = answer;
      await expect(elex.ask({ question: 'Вопрос' })).rejects.toMatchObject({ status: 503, code: 'AI_UNAVAILABLE' });
    }
  });

  test('подпись «Понял вопрос так» из самого поля убирается: экран ставит её сам', () => {
    for (const label of ['Понял вопрос так: ', 'Саволни шундай тушундим: ', '']) {
      expect(cleanBlocks({ understood: `${label}хозяин не вернул залог` })).toEqual({ understood: 'хозяин не вернул залог' });
    }
  });

  test('человек остановил ответ: запрос к Elex обрывается, а не дописывается впустую', async () => {
    const stop = new AbortController();
    let closed;
    const upstreamClosed = new Promise((resolve) => { closed = resolve; });
    reply = (res) => { res.on('close', closed); res.writeHead(200); res.write(`data: ${JSON.stringify({ elex: { understood: 'Не то' } })}\n\n`); };
    await expect(elex.ask({ question: 'Вопрос', signal: stop.signal, onStage: () => stop.abort() })).rejects.toMatchObject({ status: 503 });
    await upstreamClosed;
  });
});

test('cleanBlocks: файл Word проходит только как base64 в пределах размера', () => {
  const docx = 'A'.repeat(400);
  expect(cleanBlocks({ document: { filename: 'isk.docx', docx, text: 'лишнее' } })).toEqual({ document: { filename: 'isk.docx', docx } });
  expect(cleanBlocks({ document: { filename: 'isk.docx', docx: '<script>alert(1)</script>'.repeat(10) } })).toBeNull();
  expect(cleanBlocks({ document: { filename: 'isk.docx', docx: 'A'.repeat(400001) } })).toBeNull();
  expect(cleanBlocks({ document: { docx } })).toBeNull();
});

test('cleanBlocks: общий формат ответа — поля проходят, лишнее и пустое отбрасывается', () => {
  expect(cleanBlocks({
    verdict: 'Уволить так нельзя.', advice: 'Лучше сначала инспекция.', depends: 'Если договор срочный — иначе.', understood: '', note: '  ',
    sections: [{ title: 'Чего не хватает', text: 'Срока оплаты' }, { title: 'Пусто' }],
    action: { label: 'Составь заявление работодателю', kind: 'x' },
    clarify: { question: 'Пришлёте оферту?', options: ['Ссылка', 'Вставлю текст'], input: 'url' },
    steps: [{ title: 'Подайте заявление', pay: 'бесплатно' }],
  })).toEqual({
    verdict: 'Уволить так нельзя.', advice: 'Лучше сначала инспекция.', depends: 'Если договор срочный — иначе.',
    sections: [{ title: 'Чего не хватает', text: 'Срока оплаты' }],
    action: { label: 'Составь заявление работодателю' },
    clarify: { question: 'Пришлёте оферту?', options: ['Ссылка', 'Вставлю текст'], input: 'url' },
    steps: [{ title: 'Подайте заявление', pay: 'бесплатно' }],
  });
  expect(cleanBlocks({ clarify: { question: 'Да?', options: ['а', 'б'], input: 'file' } }).clarify.input).toBeUndefined();
});

test('cleanBlocks: вопросы перед документом и следующий шаг с отказом', () => {
  const out = cleanBlocks({
    clarify: { question: 'Уточните', options: [], questions: [{ question: 'Кто вы?', options: ['Частное лицо', 'Фирма'] }, { question: 'Сумма?', options: [] }, { options: ['без вопроса'] }, { question: '3' }, { question: '4' }], skip: 'Составить черновик без ответов' },
    offer: { kind: 'document', label: 'Составить претензию', known: 'Сумма и дата уже есть', decline: 'Не сейчас', extra: 1 },
  });
  expect(out.clarify.questions).toEqual([{ question: 'Кто вы?', options: ['Частное лицо', 'Фирма'] }, { question: 'Сумма?', options: [] }, { question: '3', options: [] }]);
  expect(out.clarify.skip).toBe('Составить черновик без ответов');
  expect(out.offer).toEqual({ kind: 'document', label: 'Составить претензию', known: 'Сумма и дата уже есть', decline: 'Не сейчас' });
  expect(cleanBlocks({ offer: { kind: 'pay', label: 'Купить' } })).toBeNull();
  expect(cleanBlocks({ clarify: { question: 'Один вариант?', options: ['да'] } })).toBeNull();
});

test('cleanBlocks: варианты вопроса с пояснением и рекомендацией, строки по-прежнему проходят', () => {
  const b = cleanBlocks({ clarify: { question: 'Уточните', questions: [
    { question: 'Куда подаём жалобу?', why: 'От адресата зависит срок ответа', options: [
      { label: 'Руководителю ДПС', hint: 'Быстрее всего, ответ до 15 дней', recommended: true },
      { label: 'В СБ МВД', hint: 'Служба собственной безопасности: если сотрудник нарушил закон' },
      'В прокуратуру', { hint: 'без названия' }] },
    { question: 'Когда?', options: [] }] } });
  const [q1, q2] = b.clarify.questions;
  expect(q1).toEqual({ question: 'Куда подаём жалобу?', options: ['Руководителю ДПС', 'В СБ МВД', 'В прокуратуру'], hints: ['Быстрее всего, ответ до 15 дней', 'Служба собственной безопасности: если сотрудник нарушил закон', ''], recommended: 'Руководителю ДПС', why: 'От адресата зависит срок ответа' });
  expect(q2).toEqual({ question: 'Когда?', options: [] });
});
