const path = require('path');
const PDFDocument = require('pdfkit');

const font = (name) => path.join(__dirname, '../assets/fonts', `LiberationSans-${name}.ttf`);
const INK = '#1C1B19', MUTED = '#6B665E', BRONZE = '#8A623C', RED = '#A23B2A', LINE = '#CFC7BA';
const PROOF = { drawn: 'Начертил юрист', document: 'Документ', scan: 'Прочитано с фото, сверьте', check: 'Вывод ИИ, проверьте', words: 'Только слова', missing: 'Документа нет' };
const STATE = { open: 'ждёт исполнения', done: 'исполнено', broken: 'нарушено' };
const placeOf = (e) => e.source && [e.source.name, e.source.page && `стр. ${e.source.page}`].filter(Boolean).join(', ');

/** Цепочка дела на бумаге: звенья на нити, у каждого источник и из чего оно следует; в конце — кто кому что должен. Текст русский, как у документов. */
const chainPdf = ({ title, analysis, drawn = false }) => new Promise((resolve, reject) => {
  const chain = analysis?.chain || [];
  const name = Object.fromEntries(chain.map((e, i) => [e.id, `${i + 1}. ${e.title}`]));
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Цепочка дела — ${title}` } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
  doc.registerFont('regular', font('Regular')).registerFont('bold', font('Bold'));
  const left = 48, x = left + 26, W = doc.page.width - x - left, floor = doc.page.height - 60;
  const put = (text, { bold, size = 10, color = INK, gap = 2 } = {}) => { doc.font(bold ? 'bold' : 'regular').fontSize(size).fillColor(color).text(text, x, doc.y + gap, { width: W }); };
  const knot = (y, e) => {
    doc.save().rotate(45, { origin: [left + 6, y] }).rect(left + 2.5, y - 3.5, 7, 7).lineWidth(1.2);
    if (e.proof === 'document') doc.fillAndStroke(BRONZE, BRONZE); else doc.strokeColor(e.proof === 'missing' ? RED : BRONZE).stroke();
    doc.restore();
  };

  doc.font('bold').fontSize(18).fillColor(INK).text(title, left, doc.y, { width: W + 26 });
  const today = new Date().toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' });
  doc.font('regular').fontSize(10).fillColor(MUTED).text(drawn ? `Доска юриста · ${today} · листов ${chain.length}` : `Цепочка дела · ${today} · подтверждено документом ${chain.filter((e) => e.proof === 'document').length} из ${chain.length}`, left, doc.y + 4);
  doc.y += 18;

  chain.forEach((e, i) => {
    const lines = [
      e.date && [e.date, { size: 9, color: MUTED, gap: 0 }],
      [name[e.id], { bold: true, size: 11.5, gap: e.date ? 1 : 0 }],
      e.duty && [`${[e.duty.who, e.duty.to].filter(Boolean).join(' → ')}${e.duty.due ? `, срок: ${e.duty.due}` : ''} — ${STATE[e.duty.state] || STATE.open}`, { color: e.duty.state === 'broken' ? RED : BRONZE }],
      e.text && [e.text, {}],
      ...e.from.map((f) => [`Из чего следует: ${name[f.id]}${f.why ? ` — ${f.why}` : ''}`, { size: 9, color: MUTED }]),
      e.quote && [`«${e.quote}»`, { size: 9 }],
      [[PROOF[e.proof], placeOf(e)].filter(Boolean).join(': '), { size: 9, color: e.proof === 'missing' ? RED : MUTED }],
    ].filter(Boolean);
    const need = lines.reduce((h, [text, o]) => h + doc.font(o.bold ? 'bold' : 'regular').fontSize(o.size || 10).heightOfString(text, { width: W }) + (o.gap ?? 2), 0);
    if (doc.y + Math.min(need, 600) > floor) doc.addPage();
    const top = doc.y;
    lines.forEach(([text, o]) => put(text, o));
    knot(top + 7, e);
    if (i < chain.length - 1 && doc.y > top) {
      doc.moveTo(left + 6, top + 16).lineTo(left + 6, doc.y + 8).lineWidth(0.8).strokeColor(LINE);
      if (e.proof !== 'document') doc.dash(2.5, { space: 2.5 });
      doc.stroke().undash();
    }
    doc.y += 14;
  });

  const duties = chain.filter((e) => e.duty);
  if (duties.length) {
    if (doc.y > floor - 120) doc.addPage();
    doc.font('bold').fontSize(13).fillColor(INK).text('Кто кому что должен', left, doc.y + 6);
    duties.forEach((e) => {
      if (doc.y > floor - 50) doc.addPage();
      doc.font('bold').fontSize(10).fillColor(INK).text(`${[e.duty.who, e.duty.to].filter(Boolean).join(' → ')}: ${e.title}`, left, doc.y + 9, { width: W + 26 });
      doc.font('regular').fontSize(9).fillColor(e.duty.state === 'broken' ? RED : MUTED).text([e.duty.due && `срок: ${e.duty.due}`, STATE[e.duty.state] || STATE.open, e.from.map((f) => name[f.id]).join('; ') && `из: ${e.from.map((f) => name[f.id]).join('; ')}`].filter(Boolean).join(' · '), left, doc.y + 1, { width: W + 26 });
    });
  }
  if (doc.y > floor - 30) doc.addPage();
  doc.font('regular').fontSize(8.5).fillColor(MUTED).text(drawn ? 'Начерчено юристом на доске дела в eMaslaXat. Листы не сверены с документами автоматически.' : 'Составлено ИИ eMaslaXat по материалам дела. Цитаты с пометкой «Документ» найдены в файлах программой. Перед подачей проверьте с юристом.', left, doc.y + 18, { width: W + 26 });
  doc.end();
});

/** Отдать файл: имя по-русски, для старых программ — латиницей. */
const sendChain = async (res, item) => {
  const buffer = await chainPdf(item);
  res.set({ 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="case-chain.pdf"; filename*=UTF-8''${encodeURIComponent(`${item.drawn ? 'Доска дела' : 'Цепочка дела'} — ${item.title}.pdf`)}` });
  res.send(buffer);
};

module.exports = { chainPdf, sendChain };
