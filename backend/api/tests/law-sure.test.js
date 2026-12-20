// Поиск статей на главной: в выдачу идут только статьи, в которых lexbase уверена; нет уверенных — пусто.
const mockLaw = jest.fn();
jest.mock('../src/services/studio', () => ({ ...jest.requireActual('../src/services/studio'), lawsReady: () => true, law: (...a) => mockLaw(...a) }));
const lawBase = require('../src/services/lawBase');

const norm = (code, article, score) => ({ code, article, score, title: '', text: 't', url: 'https://lex.uz/x', status: 'active', code_full: code, act_key: code, editions: [] });

test('слабые и далёкие от первой статьи отсекаются, рассказ уходит в запрос вместе со словами закона', async () => {
  mockLaw.mockImplementation(async (_path, { code }) => ({ norms: code
    ? [norm('ГК', '985', 1.05), norm('ГК', '991', 0.81), norm('ГК', '999', 0.79)]
    : [norm('ЖК', '134', 0.147), norm('ЖК', '135', 0.14)] }));
  const out = await lawBase.searchStory('сосед затопил квартиру, не хочет платить');
  expect(out.map((x) => x.ref)).toEqual(['ст. 985 ГК РУз']);
  expect(mockLaw.mock.calls.find(([, body]) => body.code === 'ГК')[1].query).toMatch(/^сосед затопил.*возмещение вреда/);
});

test('уверенных нет — пустой список; близкие к первой остаются', async () => {
  mockLaw.mockImplementation(async () => ({ norms: [norm('УПК', '420-1', 0.158), norm('УПК', '337', 0.156)] }));
  expect(await lawBase.searchStory('привет, как дела у вас')).toEqual([]);
  mockLaw.mockImplementation(async () => ({ norms: [norm('ГК', '1116', 0.83), norm('ГК', '1134', 0.70), norm('ГК', '1135', 0.45)] }));
  expect((await lawBase.searchStory('что положено детям от покойного отца')).map((x) => x.num)).toEqual(['1116', '1134']);
});
