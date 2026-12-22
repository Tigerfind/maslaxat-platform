// Живой ход и кнопки под ответом — на языке вопроса, без служебных строк elex
const { dropService, liveLang } = require('../src/services/aiEngine/liveLang');
const { fitLang } = require('../src/services/aiEngine/fitLang');

const run = (lang, events) => {
  const out = [];
  const on = liveLang(lang, (stage, data) => out.push([stage, data]));
  events.forEach(([stage, data]) => on(stage, data));
  return { out, draft: out.map(([, d]) => d.delta || '').join('') };
};
const RU = 'Вы можете потребовать вернуть залог, и это нужно сделать письменно. Срок — десять дней. ';
const EN = 'You can demand the deposit back and you should do it in writing. The landlord has ten days. ';

test('русский черновик на английский вопрос не показываем, этап идёт', () => {
  const { out, draft } = run('en', [...RU].map((c) => ['write', { delta: c }]));
  expect(draft).toBe('');
  expect(out[0]).toEqual(['write', {}]);
});

test('черновик на языке вопроса идёт целыми фразами и ничего не теряет', () => {
  const { draft } = run('en', [...EN].map((c) => ['write', { delta: c }]));
  expect(draft).toBe(EN);
});

test('начали заново: прежний черновик не примешивается', () => {
  const { draft } = run('en', [['write', { delta: 'You can ' }], ['write', { reset: true }], ['write', { delta: EN }]]);
  expect(draft).toBe(EN);
});

test('служебная строка и методичка не мелькают в черновике', () => {
  const uz = "Siz ijara pulini qaytarishni talab qilishingiz mumkin va buning uchun ariza kerak. ";
  const { draft } = run('uzl', [...`${uz}\nDALSHE: hujjat | Ariza tuzish. Tayyor | yo‘q\n`].map((c) => ['write', { delta: c }]));
  expect(draft).toBe(`${uz}\n`);
  expect(run('ru', [['write', { delta: `${RU}Это из методички по аренде. Подайте иск. ` }]]).draft).toBe(`${RU}Подайте иск. `);
});

test('документ: черновик любой, язык бумаги выбирает человек', () => {
  expect(run('en', [['search', { doc: { kind: 'claim' } }], ['write', { delta: 'ПРЕТЕНЗИЯ' }]]).draft).toBe('ПРЕТЕНЗИЯ');
});

test('«как понял вопрос» не на языке хода не показываем', () => {
  expect(run('uz', [['read', { understood: 'Вы спрашиваете, можно ли вернуть залог по договору' }]]).out).toEqual([['read', {}]]);
  expect(run('ru', [['read', { understood: 'Вы спрашиваете, можно ли вернуть залог по договору' }]]).out[0][1].understood).toBeTruthy();
});

test('служебная строка: только заглавными и с вариантами', () => {
  expect(dropService('Javob.\n\nDALSHE: hujjat | Ariza')).toBe('Javob.');
  expect(dropService('Жавоб.\n**DАЛЬШЕ:** dokument | Ариза')).toBe('Жавоб.');
  expect(dropService('Дальше: подайте иск')).toBe('Дальше: подайте иск');
});

test('ответ на языке хода, кнопки — нет: переводим только кнопки', async () => {
  const tr = async (text) => text.split('\n').map((l) => `[en] ${l}`).join('\n');
  const out = await fitLang({ reply: EN, blocks: { verdict: 'Yes', understood: 'Вы спрашиваете, можно ли вернуть залог', next: 'Составить претензию арендодателю', clarify: { question: 'Есть ли у вас договор?', options: ['Да, есть', 'Нет'] }, offer: { kind: 'document', label: 'Draft the claim' } } }, 'en', tr);
  expect(out.reply).toBe(EN);
  expect(out.blocks).toEqual({ verdict: 'Yes', next: '[en] Составить претензию арендодателю', clarify: { question: '[en] Есть ли у вас договор?', options: ['[en] Да, есть', '[en] Нет'] }, offer: { kind: 'document', label: 'Draft the claim' } });
});

test('вопрос с вариантами списком в конце ответа становится кнопками; обычный список — нет', () => {
  const { clarifyFromList } = require('../src/services/aiEngine');
  const out = clarifyFromList('Подайте иск.\n\nКакое основание указано в приказе?\n\n- Сокращение\n- По соглашению сторон');
  expect(out).toEqual({ text: 'Подайте иск.', clarify: { question: 'Какое основание указано в приказе?', options: ['Сокращение', 'По соглашению сторон'] } });
  ['Что делать?\n\n1. Напишите претензию.\n2. Подайте иск.\n\nСрок — месяц.', 'Документы:\n- паспорт\n- договор', 'Ответьте на вопросы. Готовы?\n- Есть ли договор?\n- Есть ли чек?']
    .forEach((x) => expect(clarifyFromList(x).clarify).toBeNull());
});
