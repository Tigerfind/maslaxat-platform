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
