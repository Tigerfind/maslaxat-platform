// Цепочка дела без базы законов: обязанности доходят до страницы, PDF собирается.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { prove } = require('../src/services/caseChain');
const { chainPdf } = require('../src/services/chainPdf');

const link = (id, kind, title, more = {}) => ({ id, kind, date: '', title, text: 'текст', source: 'рассказ', quote: '', who: '', to: '', due: '', state: '', from: [], ...more });

test('обязанность помнит, кто кому должен и из чего это вытекает; всё это есть в PDF', async () => {
  const file = path.join(os.tmpdir(), `chain-${process.pid}.txt`);
  fs.writeFileSync(file, 'Трудовой договор от 5 марта 2025 года. Работник принят на должность бухгалтера.');
  const analysis = await prove({ risks: [], chain: [
    link('e1', 'event', 'Приняли на работу', { date: '05.03.2025', source: 'договор.txt', quote: 'принят на должность бухгалтера' }),
    link('e2', 'duty', 'Выплатить расчёт', { who: 'Работодатель', to: 'Работник', due: '10.11.2026', state: 'broken', from: [{ id: 'e1', why: 'договор' }, { id: 'выдумано', why: 'x' }] }),
  ] }, { files: [{ path: file, name: 'договор.txt' }] });
  fs.unlinkSync(file);

  expect(analysis.chain[0]).toMatchObject({ proof: 'document', source: { name: 'договор.txt' } });
  expect(analysis.chain[0].duty).toBeUndefined();
  expect(analysis.chain[1]).toMatchObject({ duty: { who: 'Работодатель', to: 'Работник', due: '10.11.2026', state: 'broken' }, from: [{ id: 'e1', why: 'договор' }] });

  // pdf-parse внутри jest не запускается, поэтому текст читает отдельный процесс
  const reader = "const{PDFParse}=require('pdf-parse');const p=new PDFParse({data:require('fs').readFileSync(0)});p.getText().then((r)=>{process.stdout.write(r.text);return p.destroy()})";
  const text = execFileSync(process.execPath, ['-e', reader], { cwd: path.join(__dirname, '..'), input: await chainPdf({ title: 'Увольнение', analysis }) }).toString();
  expect(text).toContain('Кто кому что должен');
  expect(text).toContain('Работодатель → Работник: Выплатить расчёт');
  expect(text).toContain('нарушено');
});

test('участники: имя сверено с документом, нити только к своим и к звеньям, чужие id выброшены', async () => {
  const analysis = await prove({ risks: [], chain: [link('e1', 'event', 'Договор')], parties: [
    { id: 'p1', kind: 'company', name: 'ООО «Шахар Маркет»', role: 'покупатель', side: 'theirs', ties: [{ to: 'e1', label: 'подписал' }, { to: 'e9', label: 'нет такого' }] },
    { id: 'p2', kind: 'person', name: 'Юсупов А. А.', role: 'учредитель, 60%', side: 'theirs', ties: [{ to: 'p1', label: 'учредитель · 60%' }, { to: 'p2', label: 'сам себе' }] },
    { id: 'x', kind: 'person', name: 'Без id', role: '', side: 'ours', ties: [] },
  ] }, { files: [], description: 'Покупатель ООО «Шахар Маркет» не платит, учредитель — Юсупов А. А.' });
  expect(analysis.parties).toEqual([
    { id: 'p1', kind: 'company', name: 'ООО «Шахар Маркет»', role: 'покупатель', side: 'theirs', seen: true, ties: [{ to: 'e1', label: 'подписал' }] },
    { id: 'p2', kind: 'person', name: 'Юсупов А. А.', role: 'учредитель, 60%', side: 'theirs', seen: true, ties: [{ to: 'p1', label: 'учредитель · 60%' }] },
  ]);
  const made = await prove({ risks: [], chain: [], parties: [{ id: 'p1', kind: 'person', name: 'Петров И. И.', role: '', side: 'ours', ties: [] }] }, { files: [], description: 'меня уволили' });
  expect(made.parties[0].seen).toBe(false); // имени нет в материалах — на доске «проверьте имя»
});
