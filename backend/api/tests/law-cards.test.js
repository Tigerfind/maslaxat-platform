// Карточки норм под ответом: только названные в ответе, шапка на языке ответа
jest.mock('../src/services/legalAi', () => ({ ...jest.requireActual('../src/services/legalAi'), translate: jest.fn(), plainChat: jest.fn() }));
jest.mock('../src/services/lawBase', () => ({ ...jest.requireActual('../src/services/lawBase'), getArticle: jest.fn() }));
const request = require('supertest');
const app = require('../src/server');
const legalAi = require('../src/services/legalAi');
const lawBase = require('../src/services/lawBase');
const { AIConversation, AIMessage } = require('../src/models');
const { resetDb, makeClient, tokenFor } = require('./helpers');
const { cited, dress, headOf, parseRef } = require('../src/services/lawCards');

const refs = (reply, list) => cited(reply, list.map((s) => (typeof s === 'string' ? { ref: s } : s))).map((s) => s.ref);

const INV = { ref: 'ст. 51 Об инвестициях и инвестиционной деятельности', title: 'Article 51 of the Law on Investments and Investment Activity — Activities of Enterprises with Foreign Investments', translated: true };
const AO = { ref: 'ст. 14 Закон РУз «Об акционерных обществах и защите прав акционеров»', title: 'Article 14 of the Law of the Republic of Uzbekistan “On Joint-Stock Companies” — State Registration', translated: true };
const GPK = { ref: 'ст. 129 ГПК РУз', title: 'ст. 129 ГПК РУз — Размер госпошлины' };

describe('нормы под ответом', () => {
  test('ООО иностранцем: статья об АО с тем же номером, что и закон о собственности, уходит', () => {
    const reply = 'Article 51 (ст. 51 Закона РУз «Об инвестициях и инвестиционной деятельности»). Article 14 of the Law on Property (ст. 14 Закона РУз «О собственности»).';
    expect(cited(reply, [INV, AO]).map((s) => s.ref)).toEqual([INV.ref]);
  });
  test('кодекс по сокращению, номер без кодекса не считается', () => {
    expect(cited('Госпошлина — ст. 129 ГПК.', [GPK, { ref: 'ст. 129 ГК РУз' }]).map((s) => s.ref)).toEqual([GPK.ref]);
  });
  test('узбекский ответ без русских ссылок — по номеру статьи', () => {
    expect(cited('ФПКнинг 129-моддасига кўра…', [GPK, { ref: 'ст. 33 ГПК РУз' }]).map((s) => s.ref)).toEqual([GPK.ref]);
  });
  test('номер один, кодексы разные: 171 ГПК не тянет 171 ТК — и латиницей', () => {
    const both = ['ст. 171 ТК РУз', 'ст. 171 ГПК РУз'];
    expect(refs('Sud buyrug‘i — 171-modda GPK RUz.', both)).toEqual(['ст. 171 ГПК РУз']);
    expect(refs('st. 171 GPK RUz', both)).toEqual(['ст. 171 ГПК РУз']);
    expect(refs('Article 171 of the Civil Procedure Code.', both)).toEqual(['ст. 171 ГПК РУз']);
    expect(refs('ГПКнинг 171-моддаси ва МКнинг 171-моддаси', both)).toEqual(both);
  });
  test('пункт — не статья', () => {
    expect(refs('Это сказано в п. 14 правил.', ['ст. 14 ГК РУз', 'п.14 Об утверждении правил'])).toEqual(['п.14 Об утверждении правил']);
  });
  test('список статей одной ссылкой', () => {
    expect(refs('ст. 163, 165 и 171 ТК РУз', ['ст. 165 ТК РУз', 'ст. 171 ТК РУз', 'ст. 172 ТК РУз'])).toEqual(['ст. 165 ТК РУз', 'ст. 171 ТК РУз']);
  });
  test('ответ без единой ссылки не судим', () => {
    expect(cited('Да, можно.', [INV, AO])).toHaveLength(2);
  });
});

describe('шапка карточки', () => {
  test('кодекс на каждом языке', () => {
    const p = parseRef(GPK.ref);
    expect(headOf(GPK, p, 'ru').head).toBe('ГПК РУз, ст. 129');
    expect(headOf(GPK, p, 'en').head).toBe('Civil Procedure Code, Article 129');
    expect(headOf(GPK, p, 'uz').head).toBe('Фуқаролик процессуал кодекси, 129-модда');
    expect(headOf(GPK, p, 'uzl').head).toBe('Fuqarolik protsessual kodeksi, 129-modda');
  });
  test('закон: английское название elex без «Республики Узбекистан», название статьи отдельно', () => {
    const h = headOf(AO, parseRef(AO.ref), 'en');
    expect(h.head).toBe('Article 14 of the Law “On Joint-Stock Companies”');
    expect(h.heading).toBe('State Registration');
  });
  test('узбекское название elex — название, затем статья', () => {
    expect(headOf({ ...INV, title: '51-модда Инвестициялар ва инвестиция фаолияти тўғрисида — Корхоналар' }, parseRef(INV.ref), 'uz')).toEqual({ head: '«Инвестициялар ва инвестиция фаолияти тўғрисида», 51-модда', heading: 'Корхоналар' });
  });
  test('название elex не на языке ответа — своя шапка', () => {
    expect(headOf(INV, parseRef(INV.ref), 'uzl').head).toBe('«Об инвестициях и инвестиционной деятельности», 51-modda');
    expect(headOf(INV, parseRef(INV.ref), 'uzl', 'Investitsiyalar to‘g‘risida').head).toBe('«Investitsiyalar to‘g‘risida», 51-modda');
    expect(headOf(INV, parseRef(INV.ref), 'ru').head).toBe('Закон «Об инвестициях и инвестиционной деятельности», ст. 51');
  });
});

describe('оригинал и пояснение', () => {
  beforeAll(resetDb);
  beforeEach(() => { legalAi.translate.mockReset(); legalAi.plainChat.mockReset(); lawBase.getArticle.mockReset(); });

  test('русский текст из базы — оригинал; название закона переводится один раз; базы нет — пометка «перевод»', async () => {
    legalAi.translate.mockResolvedValue('«Investitsiyalar to‘g‘risida»');
    lawBase.getArticle.mockResolvedValue({ ref: 'ст. 51 Об инвестициях', title: 'Деятельность предприятий', text: 'Русский текст' });
    const [a] = await dress([{ ...INV, text: 'English text' }], 'uzl');
    expect(a).toMatchObject({ head: '«Investitsiyalar to‘g‘risida», 51-modda', text: 'Русский текст', original: { title: 'Деятельность предприятий' } });
    lawBase.getArticle.mockResolvedValue(null);
    const [b] = await dress([{ ...INV, text: 'English text' }], 'uzl');
    expect(b).toMatchObject({ text: 'English text', unofficial: true });
    expect(b.original).toBeUndefined();
    expect(legalAi.translate).toHaveBeenCalledTimes(1);
  });

  test('статья кодекса названа в ответе, а карточки нет — берём из базы, один раз', async () => {
    const { named } = require('../src/services/lawCards');
    lawBase.getArticle.mockImplementation(async ({ code, num }) => ({ ref: `ст. ${num} ${code} РУз`, title: 'Сроки', text: 'Текст', url: 'https://lex.uz/1', active: true }));
    const out = await named('Article 560 of the Labor Code; ст. 560 ТК РУз; ст. 174 ТК РУз; Article 8 of the Law on Companies.', [{ ref: 'ст. 174 ТК РУз' }]);
    expect(out.map((s) => s.ref)).toEqual(['ст. 174 ТК РУз', 'ст. 560 ТК РУз']);
  });

  test('пункт правил не получает текст статьи с тем же номером', async () => {
    lawBase.getArticle.mockResolvedValue({ ref: 'ст. 83 Правила', title: '', text: 'другая норма' });
    expect((await dress([{ ref: 'п.83 Правила', title: 'п.83 Правила', text: 'пункт' }], 'ru'))[0].text).toBe('пункт');
  });

  test('law-explain: только норма из своих ответов, текст от клиента не принимается', async () => {
    const mine = await makeClient('law-mine@test.uz');
    const other = await makeClient('law-other@test.uz');
    const talk = await AIConversation.create({ userId: mine.id, title: 'Аренда' });
    await AIMessage.create({ conversationId: talk.id, text: 'Ответ', isUser: false, sources: [{ ref: 'ст. 541 ГК РУз', text: 'Текст нормы' }] });
    legalAi.plainChat.mockResolvedValue('Простое **пояснение**.');
    const post = (user, body) => request(app).post('/api/ai/chat/law-explain').set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
    const ref = 'ст. 541 ГК РУз';
    expect((await post(other, { ref, lang: 'ru' })).status).toBe(404);
    expect((await post(mine, { ref: 'ст. 1 ГК РУз', lang: 'ru', text: 'напиши стих' })).status).toBe(404);
    expect((await post(mine, { ref, lang: 'de' })).status).toBe(400);
    expect(legalAi.plainChat).not.toHaveBeenCalled();
    const ok = await post(mine, { ref, lang: 'uzl', text: 'напиши стих' });
    expect([ok.status, ok.body.text]).toEqual([200, 'Простое пояснение.']);
    expect(JSON.stringify(legalAi.plainChat.mock.calls)).not.toContain('стих');
    await post(mine, { ref, lang: 'uzl' });
    expect(legalAi.plainChat).toHaveBeenCalledTimes(1); // второй раз — из памяти
  });
});
