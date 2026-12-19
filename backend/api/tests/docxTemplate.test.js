const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { sequelize, models, resetDb, tokenFor, makeClient, makeLawyer } = require('./helpers');
const app = require('../src/server');
const { sheetOf } = require('../src/services/docxTemplate');
const { toDocx } = require('../src/services/docx');

afterAll(() => sequelize.close());

test('пробелы шаблона: скобки любого вида и подчёркивания', () => {
  const { body, blanks } = sheetOf('Договор оказания услуг\n\nг. Ташкент  {{дата}}\nПРЕДМЕТ ДОГОВОРА\nИсполнитель {ФИО} и заказчик <<заказчик>>, цена ______ сум, срок ………\nПодпись: ________ (ФИО)');
  expect(body.split('\n')).toEqual([
    '# Договор оказания услуг', 'г. Ташкент [дата]', '## ПРЕДМЕТ ДОГОВОРА',
    'Исполнитель [ФИО] и заказчик [заказчик], цена [пропуск 1] сум, срок [пропуск 2]', 'Подпись: [ФИО]',
  ]);
  expect(blanks).toBe(5);
  expect(() => sheetOf('   ')).toThrow(/нет текста/);
});

test('лист из своего DOCX: только владелец, только DOCX; юрист сохраняет заполненный лист', async () => {
  await resetDb();
  const client = await makeClient();
  const { user: lawyer } = await makeLawyer();
  const file = path.join(os.tmpdir(), `tpl-${Date.now()}.docx`);
  fs.writeFileSync(file, await toDocx('# Доверенность\nЯ, [ФИО], доверяю [кому] получить документы.'));
  const doc = await models.Document.create({ userId: lawyer.id, name: 'Доверенность.docx', type: 'DOCX', size: 1, path: file, status: 'pending', category: 'Шаблон' });
  const post = (user, url, body) => request(app).post(url).set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
  try {
    const mine = await post(lawyer, `/api/documents/${doc.id}/template`);
    expect(mine.body).toMatchObject({ title: 'Доверенность', blanks: 2 });
    expect(mine.body.body).toContain('Я, [ФИО], доверяю [кому]');
    expect((await post(client, `/api/documents/${doc.id}/template`)).status).toBe(404);
    await doc.update({ name: 'скан.pdf' });
    expect((await post(lawyer, `/api/documents/${doc.id}/template`)).status).toBe(400);
    const saved = await post(lawyer, '/api/drafts/docx', { title: 'Доверенность', body: mine.body.body.replace('[ФИО]', 'Рустам Алиев') });
    expect(saved.status).toBe(201);
    fs.unlinkSync(saved.body.path || (await models.Document.findByPk(saved.body.id)).path);
  } finally {
    fs.unlinkSync(file);
  }
});

// Файл как из Word: пробел {{ФИО}} разрезан на три куска, рядом жирный текст и таблица
const JSZip = require('jszip');
const { fillDocx } = require('../src/services/docxTemplate');
const r = (text, bold) => `<w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
const wordFile = async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('_rels/.rels', '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/document.xml', `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
    <w:p><w:pPr><w:jc w:val="center"/></w:pPr>${r('Договор оказания услуг', true)}</w:p>
    <w:p>${r('Заказчик ')}${r('{{Ф', true)}${r('И')}${r('О}}', true)}${r(' и ООО «А&amp;Б», цена ______ сум, срок ______.')}</w:p>
    <w:tbl><w:tr><w:tc><w:p>${r('Подпись: [ФИО]')}</w:p></w:tc></w:tr></w:tbl>
  </w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
};
const xmlOf = async (buffer) => (await JSZip.loadAsync(buffer)).file('word/document.xml').async('string');

test('значения встают в исходный файл: оформление цело, разрезанный пробел собран, пустое не тронуто', async () => {
  const xml = await xmlOf(await fillDocx(await wordFile(), { ФИО: 'Каримова <А>', 'пропуск 2': '10 дней', чужое: 'x' }));
  expect(xml).toContain('<w:jc w:val="center"/>');
  expect(xml).toContain('<w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Каримова &lt;А&gt;</w:t>');
  expect(xml.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')).toContain('Заказчик Каримова &lt;А&gt; и ООО «А&amp;Б», цена ______ сум, срок 10 дней. Подпись: Каримова &lt;А&gt;');
});

test('юрист отправляет лист клиенту дела, клиент заполняет один раз, файл получают оба', async () => {
  await resetDb();
  const client = await makeClient();
  const stranger = await makeClient('other@test.uz');
  const { user: lawyer } = await makeLawyer();
  const consultation = await models.Consultation.create({ clientId: client.id, lawyerId: lawyer.id, question: 'Нужен договор', specialization: 'civil', status: 'completed', price: 100000 });
  const matter = await models.Matter.create({ lawyerId: lawyer.id, clientId: client.id, consultationId: consultation.id, title: 'Договор услуг', rate: 100000, hoursFrom: 1, hoursTo: 2, status: 'active', acceptedAt: new Date() });
  const file = path.join(os.tmpdir(), `tpl-${Date.now()}.docx`);
  fs.writeFileSync(file, await wordFile());
  const doc = await models.Document.create({ userId: lawyer.id, name: 'Договор.docx', type: 'DOCX', size: 1, path: file, status: 'pending', category: 'Шаблон' });
  const call = (user, method, url, body) => request(app)[method](`/api${url}`).set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
  const made = [];
  try {
    const own = await call(lawyer, 'post', `/documents/${doc.id}/template/fill`, { values: { ФИО: 'Алиев Р.' }, title: 'Мой договор' });
    expect(own.status).toBe(201);
    made.push(own.body.id);
    expect(await xmlOf(fs.readFileSync((await models.Document.findByPk(own.body.id)).path))).toContain('Алиев Р.');

    expect((await call(client, 'post', `/matters/${matter.id}/sheets`, { templateId: doc.id })).status).toBe(403);
    const sent = await call(lawyer, 'post', `/matters/${matter.id}/sheets`, { templateId: doc.id, values: { 'пропуск 1': '500 000' } });
    expect(sent.status).toBe(200);
    expect((await call(stranger, 'get', '/matters/sheets')).body).toEqual([]);
    const [mine] = (await call(client, 'get', '/matters/sheets')).body;
    expect(mine).toMatchObject({ id: sent.body.id, title: 'Договор', values: { 'пропуск 1': '500 000' } });
    expect(await models.Notification.count({ where: { userId: client.id, type: 'sheet_request' } })).toBe(1);

    // Три дня без ответа — одно напоминание клиенту, повторный прогон молчит
    const { remindSheets } = require('../src/services/reminderService');
    expect(await remindSheets()).toBe(0);
    await models.sequelize.query("UPDATE sheet_requests SET created_at = now() - interval '4 days'");
    expect(await remindSheets()).toBe(1);
    expect(await remindSheets()).toBe(0);
    expect(await models.Notification.count({ where: { userId: client.id, type: 'sheet_request' } })).toBe(2);
    expect((await call(lawyer, 'get', '/matters/sheets')).body[0].remindedAt).toBeTruthy();
    // Юрист напоминает сам: чужой лист не видит, второй раз за сутки нельзя, через сутки можно
    expect((await call(stranger, 'post', `/matters/sheets/${sent.body.id}/remind`)).status).toBe(403);
    expect((await call(lawyer, 'post', `/matters/sheets/${sent.body.id}/remind`)).status).toBe(429);
    await models.sequelize.query("UPDATE sheet_requests SET reminded_at = now() - interval '25 hours'");
    expect((await call(lawyer, 'post', `/matters/sheets/${sent.body.id}/remind`)).status).toBe(200);
    expect(await models.Notification.count({ where: { userId: client.id, type: 'sheet_request' } })).toBe(3);

    expect((await call(stranger, 'post', `/matters/sheets/${mine.id}/fill`, { values: {} })).status).toBe(404);
    expect((await call(client, 'post', `/matters/sheets/${mine.id}/fill`, { values: { ФИО: 'Каримова А.' } })).status).toBe(400);
    const done = await call(client, 'post', `/matters/sheets/${mine.id}/fill`, { values: { ФИО: 'Каримова А.', 'пропуск 2': '10 дней' } });
    expect(done.status).toBe(200);
    expect((await call(client, 'post', `/matters/sheets/${mine.id}/fill`, { values: { ФИО: 'x', 'пропуск 2': 'y' } })).status).toBe(409);
    const [row] = (await call(lawyer, 'get', '/matters/sheets')).body;
    expect(row).toMatchObject({ status: 'filled', title: 'Договор' });
    const paged = (await call(client, 'get', '/documents?page=1&fromLawyer=true')).body; // лист по шаблону юриста помечен у клиента и считается в фильтре
    expect(paged.fromLawyerCount).toBe(1);
    expect(Object.values(paged.categoryCounts).reduce((a, b) => a + b, 0)).toBe(await models.Document.count({ where: { userId: client.id } })); // папки считаются по всем документам
    expect(paged.documents[0]).toMatchObject({ id: done.body.id, fromLawyer: lawyer.name, lawyerReport: false });
    made.push(done.body.id, row.documentId);
    const text = (await xmlOf(fs.readFileSync((await models.Document.findOne({ where: { id: row.documentId, userId: lawyer.id } })).path))).replace(/<[^>]+>/g, '');
    expect(text).toContain('Каримова А.');
    expect(text).toContain('цена 500 000 сум, срок 10 дней');
    expect(await models.Notification.count({ where: { userId: lawyer.id, type: 'sheet_filled' } })).toBe(1);
  } finally {
    fs.unlinkSync(file);
    for (const d of await models.Document.findAll({ where: { id: made.filter(Boolean) } })) fs.existsSync(d.path) && fs.unlinkSync(d.path);
  }
});

test('имя встаёт в падеж по слову перед пустым местом, спорное остаётся как введено', () => {
  const { fillText } = require('../src/services/docxTemplate');
  const body = 'Исполнитель [юрист] обязуется оказать заказчику [клиент] услуги. Получено от [клиент], подписано с исполнителем [юрист]. Заказчик: [клиент]. Доверенность от [дата] выдана гражданке [гостья] и клиенту [кореец].';
  expect(fillText(body, { юрист: 'Алиев Рустам Бахтиярович', клиент: 'Азиза Каримова', дата: '18.12.2026', гостья: 'Гулнор Юсупова', кореец: 'Нина Ким' })).toBe(
    'Исполнитель Алиев Рустам Бахтиярович обязуется оказать заказчику Азизе Каримовой услуги. Получено от Азизы Каримовой, подписано с исполнителем Алиевым Рустамом Бахтияровичем. Заказчик: Азиза Каримова. Доверенность от 18.12.2026 выдана гражданке Гулнор Юсуповой и клиенту Нине Ким.',
  );
  // Редкие фамилии: склоняем, когда порядок и пол видны по отчеству, «угли/кизи» или имени на -а; иначе не трогаем
  const { decline } = require('../src/services/declension');
  const dative = (name) => decline(name, 1);
  expect(['Ким Виктор Иванович', 'Ким Нина Ивановна', 'Каримов Рустам Бахтияр угли', 'Каримова Азиза Бахтияр кизи', 'Мария Ковальская', 'Мустафа Юсуф', 'Черных Иван Петрович'].map(dative)).toEqual(
    ['Киму Виктору Ивановичу', 'Ким Нине Ивановне', 'Каримову Рустаму Бахтияр угли', 'Каримовой Азизе Бахтияр кизи', 'Марии Ковальской', 'Мустафе Юсуфу', 'Черных Ивану Петровичу']);
  for (const kept of ['Гулнор Ким', 'Виктор Ким', 'Рустам Умарзода', 'Каримова Азиза Бахтияр угли', 'Aziza Karimova']) expect(dative(kept)).toBe(kept);
  expect(fillText('заказчику [клиент]', { клиент: 'Азизе Каримовой' })).toBe('заказчику Азизе Каримовой');
  // лист показывает те же формы, что встанут в файл: по одной на каждое место, null — без изменений
  expect(require('../src/services/docxTemplate').formsOf('Заказчик: [клиент]. Оказать заказчику [клиент] услуги [дата], [пусто].', { клиент: 'Азиза Каримова', дата: '1.1.2026' })).toEqual([null, 'Азизе Каримовой', null, null]);
});

test('анкета для документов: видит и меняет только сам человек, в базе лежит шифром', async () => {
  await resetDb();
  const client = await makeClient();
  const other = await makeClient('other@test.uz');
  const call = (user, method, body) => request(app)[method]('/api/users/doc-facts').set('Authorization', `Bearer ${tokenFor(user)}`).send(body);
  expect((await call(client, 'get')).body).toEqual({ available: true, facts: {}, suggest: {} });
  expect((await call(client, 'put', { pinfl: '123' })).status).toBe(400);
  const saved = await call(client, 'put', { passport: ' AA 1234567 ', pinfl: '12345678901234', address: 'г. Ташкент, ул. Пример, 1', role: 'admin' });
  expect(saved.body.facts).toEqual({ passport: 'AA 1234567', pinfl: '12345678901234', address: 'г. Ташкент, ул. Пример, 1' });
  const row = await models.User.findByPk(client.id);
  expect(row.docFacts).toMatch(/^v1\./);
  expect(row.docFacts).not.toContain('1234567');
  expect(JSON.stringify(row)).not.toContain('docFacts');
  expect((await call(client, 'get')).body.facts.passport).toBe('AA 1234567');
  expect((await call(other, 'get')).body.facts).toEqual({});
  // Реквизиты юриста лежат там же; лицензию из профиля сервер предлагает, но сам не сохраняет
  const { user: lawyer } = await makeLawyer();
  await models.LawyerProfile.update({ licenseNumber: 'A-001' }, { where: { userId: lawyer.id } });
  expect((await call(lawyer, 'get')).body).toMatchObject({ facts: {}, suggest: { license: '№ A-001, от 01.01.2020, Тестовая палата' } });
  expect((await call(lawyer, 'put', { firm: 'Бюро «Пример»', account: '2020 8000 0000 0000 0001' })).body.facts).toEqual({ firm: 'Бюро «Пример»', account: '2020 8000 0000 0000 0001' });
  expect((await call(client, 'get')).body.suggest).toEqual({});
  await call(client, 'put', {});
  expect((await models.User.findByPk(client.id)).docFacts).toBeNull();
});
