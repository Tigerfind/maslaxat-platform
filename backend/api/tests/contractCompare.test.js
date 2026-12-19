const { compareTexts, wordDiff } = require('../src/services/contractCompare');

const V1 = `Договор аренды
1. Предмет договора
1.1 Арендодатель передаёт квартиру по адресу: г. Ташкент.
2.1 Плата составляет 3 000 000 сум в месяц.
2.2 Плата вносится до 5 числа каждого месяца.
3.1 Залог возвращается в течение 10 дней после выезда.
4.1 Споры решаются в суде.`;
const V2 = `Договор аренды
1. Предмет договора
1.1 Арендодатель передаёт квартиру по адресу: г. Ташкент.
2.1 Плата составляет 3 500 000 сум в месяц.
2.2 Плата вносится до 5 числа каждого месяца.
2.3 За просрочку платы начисляется пеня 1% в день.
3.1 Споры решаются в суде.`;

test('находит изменённый, добавленный и удалённый пункт, сдвиг нумерации не путает', () => {
  const { summary, clauses } = compareTexts(V1, V2);
  expect(summary).toEqual({ changed: 1, added: 1, removed: 1, same: 5 });
  const by = (status) => clauses.filter((c) => c.status === status);
  const price = by('changed').find((c) => c.num === '2.1');
  expect(price.tags).toEqual(expect.arrayContaining(['money', 'number']));
  expect(price.diff.filter((d) => d.op !== 'same').map((d) => `${d.op}:${d.text.trim()}`)).toEqual(['del:000', 'add:500']);
  expect(by('added')[0]).toMatchObject({ num: '2.3', tags: expect.arrayContaining(['liability']) });
  expect(by('removed')[0]).toMatchObject({ num: '3.1', tags: expect.arrayContaining(['term']) });
  // «4.1 Споры» стал «3.1 Споры»: тот же пункт с новым номером — не правка
  expect(by('same').find((c) => c.num === '3.1')).toMatchObject({ oldNum: '4.1' });
  // одинаковый номер при разном содержании парой не считается
  expect(compareTexts('3. Залог\n3.1 Залог возвращается сразу.', '3. Расторжение\n3.1 Договор расторгается судом.').summary).toMatchObject({ changed: 0, added: 2, removed: 2 });
  expect(compareTexts(V1, V1).summary).toMatchObject({ changed: 0, added: 0, removed: 0 });
});

test('разница слов собирается обратно в обе версии', () => {
  const diff = wordDiff('оплата в течение 5 дней', 'оплата в течение 15 рабочих дней');
  expect(diff.filter((d) => d.op !== 'add').map((d) => d.text).join('')).toBe('оплата в течение 5 дней');
  expect(diff.filter((d) => d.op !== 'del').map((d) => d.text).join('')).toBe('оплата в течение 15 рабочих дней');
});

describe('POST /api/documents/compare', () => {
  const request = require('supertest');
  const fs = require('fs');
  const { sequelize, resetDb, tokenFor, makeClient } = require('./helpers');
  const app = require('../src/server');
  const dir = process.env.UPLOAD_DIR || './uploads';
  afterAll(() => sequelize.close());

  test('сравнивает два файла, не хранит их и не принимает чужой формат', async () => {
    await resetDb();
    const auth = { Authorization: `Bearer ${tokenFor(await makeClient())}` };
    const left = fs.readdirSync(dir).length;
    const ok = await request(app).post('/api/documents/compare').set(auth)
      .attach('before', Buffer.from(V1), 'v1.txt').attach('after', Buffer.from(V2), 'v2.txt');
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ before: { name: 'v1.txt' }, summary: { changed: 1, added: 1, removed: 1 } });
    expect((await request(app).post('/api/documents/compare').set(auth).attach('before', Buffer.from(V1), 'v1.txt')).status).toBe(400);
    const bad = await request(app).post('/api/documents/compare').set(auth)
      .attach('before', Buffer.from('MZ\x90\x00binary'), 'v1.docx').attach('after', Buffer.from(V2), 'v2.txt');
    expect(bad.status).toBe(400);
    expect((await request(app).post('/api/documents/compare').attach('before', Buffer.from(V1), 'v1.txt')).status).toBe(401);
    await new Promise((r) => setTimeout(r, 300));
    expect(fs.readdirSync(dir).length).toBe(left);
  });
});
