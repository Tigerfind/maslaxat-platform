// Доска дополняется, а не чертится заново: номера листов, раскладка и отметки переживают новый разбор
jest.mock('../src/services/legalAi', () => ({ ...jest.requireActual('../src/services/legalAi'), analyzeCase: jest.fn(), translate: jest.fn(), filesToBlocks: jest.fn(async (files) => files.map((f) => ({ type: 'text', text: `ФАЙЛ ${f.name}` }))) }));
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const app = require('../src/server');
const legalAi = require('../src/services/legalAi');
const { foldSheets, keepIds, sameParty } = require('../src/services/caseKeep');
const { caseBlocks, runAnalysis } = require('../src/services/caseAnalysisService');
const { execFileSync } = require('child_process');
const { resetDb, sequelize, models, tokenFor, makeClient } = require('./helpers');

const ev = (id, title, more = {}) => ({ id, title, text: '', date: '', proof: 'words', from: [], ...more });
const doc = (name, quote) => ({ proof: 'document', source: { name }, quote });
const co = (id, name, more = {}) => ({ id, kind: 'company', name, role: '', side: 'theirs', ties: [], ...more });

const before = {
  docs: [{ id: 'd1', name: 'договор.pdf' }],
  chain: [
    ev('e1', 'Договор поставки № 14', { date: '01.03.2026', ...doc('договор.pdf', 'поставщик обязуется передать товар') }),
    ev('e2', 'Накладная № 187', { date: '10.03.2026', ...doc('договор.pdf', 'накладная 187 подписана'), from: [{ id: 'e1', why: 'поставка' }] }),
  ],
  parties: [co('p1', 'ООО «Шахар Маркет»', { ties: [{ to: 'e1', label: 'покупатель' }] })],
};
const after = {
  chain: [
    ev('e1', 'Договор поставки № 14', { date: '01.03.2026', ...doc('договор.pdf', 'поставщик обязуется передать товар') }),
    ev('e2', 'Претензия № 3', { date: '20.04.2026', ...doc('претензия.pdf', 'требуем оплатить долг в срок'), from: [{ id: 'e3', why: 'не оплатили' }] }),
    ev('e3', 'Накладная № 187', { date: '10.03.2026', ...doc('договор.pdf', 'накладная 187 подписана'), from: [{ id: 'e1', why: 'поставка' }] }),
  ],
  parties: [co('p1', 'Каримов Б. Т.', { kind: 'person', ties: [{ to: 'p2', label: 'директор' }] }), co('p2', '"Shahar Market" MChJ', { ties: [{ to: 'e2', label: 'получил' }] }), co('p3', 'Шахар Маркет ООО', { ties: [{ to: 'e3', label: 'принял' }] })],
};

test('один и тот же участник узнаётся в любой записи, однофамилец — нет', () => {
  expect(sameParty(co('', 'ООО «Шахар Маркет»'), co('', '"SHAHAR MARKET" MChJ'))).toBe(true);
  expect(sameParty(co('', 'ООО «Шахар Маркет»'), co('', 'ООО «Шахар Маркет Плюс»'))).toBe(false);
  const man = (name) => ({ kind: 'person', name });
  expect(sameParty(man('Юсупов А. А.'), man('Юсупов Анвар Алишерович'))).toBe(true);
  expect(sameParty(man('Юсупов А. А.'), man('Юсупов Б. А.'))).toBe(false);
  expect(sameParty(man('Юсупов'), man('Юсупов А. А.'))).toBe(false);
});

test('новый разбор: старое держит номера, новое получает небывалые, двойники слиты', () => {
  const out = keepIds(before, after, {}, [{ id: 'd1', name: 'договор.pdf' }, { id: 'd2', name: 'претензия.pdf' }]);
  const by = Object.fromEntries(out.chain.map((e) => [e.title, e]));
  expect(by['Договор поставки № 14'].id).toBe('e1');
  expect(by['Накладная № 187'].id).toBe('e2'); // модель перенумеровала, доска — нет
  expect(by['Претензия № 3']).toMatchObject({ id: 'e3', from: [{ id: 'e2', why: 'не оплатили' }] });
  expect(by['Претензия № 3'].added).toBeTruthy();
  expect(by['Накладная № 187'].added).toBeUndefined();
  expect(out.parties.map((p) => p.id).sort()).toEqual(['p1', 'p2']);
  expect(out.parties.find((p) => p.id === 'p1').ties.map((x) => x.to).sort()).toEqual(['e2', 'e3']);
  expect(out.grown).toMatchObject({ n: 2, docs: ['претензия.pdf'] });
  // ещё раз то же самое — ничего нового
  expect(keepIds(out, after, {}, out.docs).grown.n).toBe(0);
});

test('звено, которое модель забыла, остаётся, если его тронул человек или оно стоит на документе дела', () => {
  const prev = { ...before, chain: [...before.chain, ev('e3', 'Звонок директору'), ev('e4', 'Устная просьба подождать')] };
  const out = keepIds(prev, { chain: [after.chain[0]], parties: [] }, { links: [{ from: 'e3', to: 'e1' }] }, before.docs);
  expect(out.chain.map((e) => e.id).sort()).toEqual(['e1', 'e2', 'e3']);
});

test('«Накладная № 187» и «№ 188» — разные звенья', () => {
  const out = keepIds(before, { chain: [ev('e2', 'Накладная № 188', { date: '10.03.2026' })], parties: [] }, {}, []);
  expect(out.chain[0].id).toBe('e3');
});

test('участник, начерченный вручную, не двоится, когда его находит разбор', () => {
  const board = { rev: 2, sheets: [{ id: 'u1', kind: 'person', title: 'Каримов Б. Т.', role: 'учредитель', side: 'theirs' }], links: [{ from: 'u1', to: 'e1' }], pos: { u1: { x: 5, y: 7 } } };
  const out = foldSheets({ chain: before.chain, parties: [{ id: 'p2', kind: 'person', name: 'Каримов Бахтиёр Тахирович', role: 'директор', side: 'neutral', ties: [] }] }, board);
  expect(out.board).toMatchObject({ rev: 3, sheets: [], links: [{ from: 'p2', to: 'e1' }], pos: { p2: { x: 5, y: 7 } } });
  expect(out.analysis.parties[0]).toMatchObject({ role: 'учредитель', side: 'theirs' });
});

describe('на деле из базы', () => {
  let owner; let item; const files = [];
  const auth = (r) => r.set('Authorization', `Bearer ${tokenFor(owner)}`);
  const addDoc = (name) => {
    const file = path.join(os.tmpdir(), `keep-${process.pid}-${files.length}.txt`);
    fs.writeFileSync(file, 'текст'); files.push(file);
    return models.Document.create({ userId: owner.id, clientCaseId: item.id, name, type: 'TXT', size: 5, path: file, status: 'pending' });
  };
  beforeAll(async () => {
    await resetDb();
    owner = await makeClient('keep@test.uz');
    item = await models.ClientCase.create({ clientId: owner.id, title: 'Поставка', description: 'Нам должны', analysisStatus: 'analyzing', analysisStartedAt: new Date() });
    await addDoc('договор.pdf');
  });
  afterAll(async () => { files.forEach((f) => fs.unlinkSync(f)); await sequelize.close(); });

  test('раскладка сохраняется без спора версий, чужие номера и дальние места отброшены; документ со стороны ждёт и ложится на доску', async () => {
    legalAi.analyzeCase.mockResolvedValueOnce({ title: 'т', chain: before.chain, parties: before.parties, risks: [], steps: [], digests: [{ name: 'договор.pdf', facts: ['п. 5.2: неустойка 0,4%'] }] });
    await runAnalysis(await models.ClientCase.findByPk(item.id));
    const pos = await auth(request(app).put(`/api/client/cases/${item.id}/board`)).send({ pos: { e2: { x: 400.4, y: -20 }, p1: { x: 1e9, y: 0 }, zz: { x: 1, y: 1 } } });
    expect(pos.body.pos).toEqual({ e2: { x: 400, y: -20 }, p1: { x: 20000, y: 0 } });
    // старый экран сохраняет листы и о раскладке не знает — она остаётся
    const old = await auth(request(app).put(`/api/client/cases/${item.id}/board`)).send({ rev: 0, sheets: [], links: [], marks: [{ from: 'e1', to: 'e2', ok: true }] });
    expect(old.body).toMatchObject({ rev: 1, pos: { e2: { x: 400, y: -20 } } });

    await addDoc('претензия.pdf');
    expect((await auth(request(app).get(`/api/client/cases/${item.id}/analysis`))).body.waiting).toEqual(['претензия.pdf']);

    legalAi.analyzeCase.mockResolvedValueOnce({ title: 'т', ...after, risks: [], steps: [], digests: [] });
    await runAnalysis(await models.ClientCase.findByPk(item.id));
    const view = (await auth(request(app).get(`/api/client/cases/${item.id}/analysis`))).body;
    expect(view.waiting).toEqual([]);
    expect(view.board).toMatchObject({ marks: [{ from: 'e1', to: 'e2', ok: true }], pos: { e2: { x: 400, y: -20 } } });
    expect(view.analysis.grown).toMatchObject({ n: 2, docs: ['претензия.pdf'] });
    expect(legalAi.analyzeCase.mock.calls[1][0].before).toHaveLength(2);
  });

  test('вопрос в чат несёт выжимку, а целиком — только непрочитанный документ', async () => {
    await addDoc('ответ.pdf');
    const text = (await caseBlocks(await models.ClientCase.findByPk(item.id))).map((b) => b.text).join('\n');
    expect(text).toContain('ФАЙЛ ответ.pdf');
    expect(text).not.toContain('ФАЙЛ договор.pdf');
    expect(text).toContain('[e1] 01.03.2026 Договор поставки № 14');
  });

  test('слова доски переводятся один раз и хранятся; строка без перевода остаётся как в деле', async () => {
    legalAi.translate.mockImplementation(async (text) => text.split('\n').filter((l) => !l.includes('Накладная')).map((l) => l.replace(/\| .*/, '| translated')).join('\n'));
    const ask = () => auth(request(app).post(`/api/client/cases/${item.id}/words`)).set('X-UI-Lang', 'en').send({});
    const first = (await ask()).body;
    expect(first.done).toBe(false);
    expect(first.words['Договор поставки № 14']).toBe('translated');
    expect(first.words['Накладная № 187']).toBeUndefined();
    const view = (await auth(request(app).get(`/api/client/cases/${item.id}/analysis`)).set('X-UI-Lang', 'en')).body;
    expect(view.words['Договор поставки № 14']).toBe('translated');
    expect(view.analysis.words).toBeUndefined();
    legalAi.translate.mockClear();
    await ask();
    expect(legalAi.translate.mock.calls[0][0].split('\n')).toHaveLength(1); // только то, что не перевелось
    legalAi.translate.mockClear();
    expect((await auth(request(app).post(`/api/client/cases/${item.id}/words`)).set('X-UI-Lang', 'ru').send({})).body).toEqual({ words: {}, done: true });
    expect(legalAi.translate).not.toHaveBeenCalled();
  });

  test('PDF: первой страницей — схема с экрана с легендой на его языке, мусор в схеме не рисуется', async () => {
    const scene = {
      nodes: [{ id: 'e1', x: 0, y: 0, art: 'contract', tone: 'doc', tag: 'Contract', name: 'Supply agreement' }, { id: 'e2', x: 400, y: 0, art: '__proto__', tone: 'x', name: 'Waybill 187' }, { id: 'zz', x: 0, y: 0, name: 'ALIEN' }],
      links: [{ kind: 'base', d: 'M176 40 C 250 40, 330 40, 400 40', label: 'delivery', x: 288, y: 40 }, { kind: 'base', d: 'M0 0 <script>', label: 'BAD', x: 1, y: 1 }],
      legend: [{ key: 'base', text: 'what follows from what' }, { key: 'nope', text: 'NOPE' }], sides: [{ key: 'ours', text: 'our side' }],
    };
    const res = await auth(request(app).post(`/api/client/cases/${item.id}/chain.pdf`)).set('X-UI-Lang', 'en').send({ scene }).buffer(true).parse((r, cb) => { const parts = []; r.on('data', (c) => parts.push(c)); r.on('end', () => cb(null, Buffer.concat(parts))); });
    expect(res.status).toBe(200);
    expect(decodeURIComponent(res.headers['content-disposition'])).toContain('Case chain — Поставка.pdf');
    const reader = "const{PDFParse}=require('pdf-parse');const p=new PDFParse({data:require('fs').readFileSync(0)});p.getText().then((r)=>{process.stdout.write(r.text);return p.destroy()})";
    const text = execFileSync(process.execPath, ['-e', reader], { cwd: path.join(__dirname, '..'), input: res.body }).toString();
    const first = text.split(/-- 1 of/)[0];
    expect(first).toContain('Case map');
    expect(first).toContain('Supply agreement');
    expect(first).toContain('delivery');
    expect(first).toContain('what follows from what');
    expect(text).not.toMatch(/ALIEN|BAD|NOPE/);
  });
});
