// Ответы сервера на языке интерфейса: каталог полон, имена и файлы целы, без заголовка всё как раньше
const fs = require('fs');
const path = require('path');
const babel = require('@babel/parser');
const request = require('supertest');
const app = require('../src/server');
const rows = require('../src/i18n/messages');
const { sayBody, sayNote, translate } = require('../src/i18n/serverText');
const { toLatin } = require('../src/utils/uzLatin');
const { resetDb, sequelize, models, makeClient, tokenFor } = require('./helpers');

const SRC = path.join(__dirname, '../src');
const CYR = /[а-яё]{2}/i;
// Это читает модель или журнал, а не человек
const INNER = /^(Распознавание речи|\{1\}: (нужен|одно|нужно)|вместо имён и названий стоят метки)/;
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));

/** Все русские тексты, уходящие человеку: поля error/message и аргументы fail(…), new Error(…). */
const said = () => {
  const out = new Map();
  const texts = (n) => {
    if (!n) return [];
    if (n.type === 'StringLiteral') return [n.value];
    if (n.type === 'TemplateLiteral') return [n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? `{${i + 1}}` : '')).join('')];
    if (n.type === 'ConditionalExpression') return [...texts(n.consequent), ...texts(n.alternate)];
    if (n.type === 'LogicalExpression') return [...texts(n.left), ...texts(n.right)];
    if (n.type === 'AssignmentPattern') return texts(n.right);
    return [];
  };
  const visit = (n, file) => {
    if (!n || typeof n.type !== 'string') return;
    const add = (list) => list.filter((s) => CYR.test(s) && !INNER.test(s)).forEach((s) => out.set(s, `${path.relative(SRC, file)}:${n.loc.start.line}`));
    if (n.type === 'ObjectProperty' && ['error', 'message', 'analysisError'].includes(n.key.name)) add(texts(n.value));
    if (n.type === 'ClassMethod' && n.kind === 'constructor') add(n.params.flatMap(texts));
    if (n.type === 'NewExpression' || n.type === 'CallExpression') {
      if (['logger', 'console'].includes(n.callee.object?.name)) return;
      if (/Error$|^(fail|bad|refuse|error)/i.test(n.callee.name || n.callee.property?.name || '')) add(n.arguments.flatMap(texts));
    }
    Object.values(n).forEach((v) => { if (Array.isArray(v)) v.forEach((x) => visit(x, file)); else if (v && typeof v.type === 'string') visit(v, file); });
  };
  files(SRC).filter((f) => !/\/(seeds|scripts|data|i18n)\//.test(f)).forEach((f) => visit(babel.parse(fs.readFileSync(f, 'utf8')).program, f));
  return out;
};

test('у каждого русского сообщения сервера есть перевод', () => {
  const all = said();
  expect(all.size).toBeGreaterThan(400);
  const lost = [...all].filter(([text]) => translate(text, 'en', { loose: true }) === null).map(([text, at]) => `${at} ${text}`);
  expect(lost).toEqual([]);
});

test('каталог: в английском нет кириллицы, в узбекском нет русских букв ы и щ, подстановки на месте', () => {
  for (const [ru, uz, en] of rows) {
    expect(en).not.toMatch(/[а-яё]/i);
    // подписи чужого интерфейса (LinkedIn) остаются как на его кнопках
    expect(uz.replace(/«Ещё»|«Сохранить в PDF»/g, '')).not.toMatch(/[ыщ]/i);
    for (const slot of ru.match(/\{\d\}/g) || []) { expect(uz).toContain(slot); expect(en).toContain(slot); }
  }
});

test('подставленное имя файла не переводится и не меняет письма, даже в латинице', () => {
  const text = 'Не удалось прочитать «Расписка Юсупова.jpg». Загрузите его в формате PDF или DOCX.';
  expect(translate(text, 'uzl')).toBe('«Расписка Юсупова.jpg» faylini oʻqib boʻlmadi. Uni PDF yoki DOCX formatida yuklang.');
  expect(translate(text, 'en')).toMatch(/^Could not read “Расписка Юсупова\.jpg”/);
});

test('незнакомый текст — общая фраза по коду; ответ ИИ и коды не трогаем', () => {
  expect(sayBody({ error: 'Новая незнакомая беда' }, 'en', 404).error).toBe('Not found.');
  expect(sayBody({ error: 'Unexpected token in JSON' }, 'ru', 400).error).toBe('Проверьте данные и попробуйте ещё раз.');
  expect(sayBody({ error: 'NO_TEXT' }, 'uz', 422).error).toBe('NO_TEXT');
  const reply = 'Оплата аренды: до 10 числа каждого месяца';
  expect(sayBody({ message: reply }, 'en').message).toBe(reply);
  const list = [{ error: 'Дело не найдено' }];
  expect(sayBody(list, 'en')).toBe(list);
});

test('уведомление: заголовок и текст на языке читателя, имя цело', () => {
  expect(sayNote({ id: 1, title: 'Консультация перенесена', message: 'Алишер перенёс консультацию на 2026-12-30 в 10:00' }, 'en'))
    .toEqual({ id: 1, title: 'Consultation rescheduled', message: 'Алишер moved the consultation to 2026-12-30 at 10:00' });
  expect(sayNote({ title: 'Дело перешло на стадию: апелляция', message: 'Ремонт' }, 'uz').title).toBe('Иш янги босқичга ўтди: апелляция');
});

test('латиница на сервере та же, что на сайте', async () => {
  const code = fs.readFileSync(path.join(__dirname, '../../../frontend/src/utils/uzLatin.js'), 'utf8');
  const body = (s) => s.slice(s.indexOf('const MAP'), s.indexOf('return out;')).replace('export const', 'const');
  expect(body(fs.readFileSync(path.join(SRC, 'utils/uzLatin.js'), 'utf8'))).toBe(body(code));
  expect(toLatin('Қайтадан киринг')).toBe('Qaytadan kiring');
});

describe('через API', () => {
  let client;
  beforeAll(async () => { await resetDb(); client = await makeClient('lang@test.uz'); });
  afterAll(() => sequelize.close());
  const login = (lang) => { const r = request(app).post('/api/auth/login').send({ email: 'lang@test.uz', password: 'нет' }); return lang ? r.set('X-UI-Lang', lang) : r; };

  test('одна ошибка входа — на четырёх языках; без заголовка и с чужим — по-русски', async () => {
    const texts = {};
    for (const lang of ['ru', 'uz', 'uzl', 'en', 'xx', '']) texts[lang] = (await login(lang)).body.error;
    expect(texts).toEqual({
      ru: 'Неверный email или пароль', uz: 'Email ёки парол нотўғри', uzl: 'Email yoki parol notoʻgʻri', en: 'Wrong email or password',
      xx: 'Неверный email или пароль', '': 'Неверный email или пароль',
    });
  });

  test('сохранённая ошибка разбора, уведомления и поток чата — тоже', async () => {
    const auth = (r) => r.set('Authorization', `Bearer ${tokenFor(client)}`).set('X-UI-Lang', 'en');
    const item = await models.ClientCase.create({ clientId: client.id, title: 'Залог', analysisStatus: 'failed', analysisError: 'ИИ сейчас недоступен. Попробуйте позже.' });
    expect((await auth(request(app).get(`/api/client/cases/${item.id}/analysis`))).body.error).toBe('The AI is unavailable right now. Try again later.');
    await models.Notification.create({ userId: client.id, type: 'case_analyzed', title: 'Дело разобрано', message: 'Залог' });
    expect((await auth(request(app).get('/api/notifications'))).body.notifications[0]).toMatchObject({ title: 'Your case has been analysed', message: 'Залог' });
    const res = await auth(request(app).post('/api/ai/chat/message')).set('Accept', 'application/x-ndjson').buffer(true)
      .parse((r, done) => { let s = ''; r.on('data', (d) => { s += d; }); r.on('end', () => done(null, s)); }).send({ message: ' ' });
    expect(JSON.parse(res.body.trim().split('\n').pop()).body.error).toBe('The message can’t be empty');
  });
});
