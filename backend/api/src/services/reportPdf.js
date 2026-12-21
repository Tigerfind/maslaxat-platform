const path = require('path');
const PDFDocument = require('pdfkit');

// Liberation Sans лежит в репозитории: в стандартных шрифтах PDF нет кириллицы
const font = (name) => path.join(__dirname, '../assets/fonts', `LiberationSans-${name}.ttf`);
const INK = '#1C1B19';
const MUTED = '#6B665E';
const BRONZE = '#8A623C';
const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const STATUS = { sent: 'ждёт оплаты', disputed: 'оспорен', paid: 'оплачен' };

const spaced = (n) => String(Math.round(n || 0)).replace(/\B(?=(\d{3})+$)/g, ' ');
const money = (n) => `${spaced(n)} сум`;
const hours = (min) => (min >= 60 ? `${Math.floor(min / 60)} ч ${min % 60 ? `${min % 60} мин` : ''}`.trim() : `${min || 0} мин`);
// Даты в отчёте по ташкентскому времени, как в кабинете
const day = (date) => new Date(date).toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent', day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s*г\.$/, '');
const monthName = (month) => `${MONTHS[Number(month.slice(5)) - 1]} ${month.slice(0, 4)}`;
const titleOf = (report) => (report.period ? `Отчёт о работе за ${monthName(report.period.month)}` : 'Отчёт по делам');

/** Отчёт по клиенту одним файлом PDF. Текст только русский, как у составленных документов. */
const reportPdf = (report, lawyerName) => new Promise((resolve, reject) => {
  const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `${titleOf(report)} — ${report.client.name}`, Author: lawyerName } });
  const chunks = [];
  doc.on('data', (chunk) => chunks.push(chunk)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
  doc.registerFont('regular', font('Regular')).registerFont('bold', font('Bold'));
  const x = doc.page.margins.left;
  const W = doc.page.width - x * 2;

  const room = (need) => { if (doc.y > doc.page.height - doc.page.margins.bottom - need) doc.addPage(); };
  const section = (name) => {
    room(70);
    doc.moveDown(1).font('bold').fontSize(11).fillColor(INK).text(name, x, doc.y);
    doc.moveTo(x, doc.y + 3).lineTo(x + W, doc.y + 3).lineWidth(0.5).strokeColor('#D8D2C8').stroke();
    doc.moveDown(0.7);
  };
  const row = (left, right = '', sub = '') => {
    room(40);
    const y = doc.y;
    doc.font('regular').fontSize(10).fillColor(INK).text(right, x, y, { width: W, align: 'right' });
    doc.text(left, x, y, { width: W - 150 });
    if (sub) doc.fontSize(8.5).fillColor(MUTED).text(sub, x, doc.y + 1, { width: W - 150 });
    doc.moveDown(0.55);
  };

  doc.font('bold').fontSize(18).fillColor(INK).text(titleOf(report), x, doc.y);
  doc.moveDown(0.3).font('regular').fontSize(10).fillColor(MUTED).text(`Клиент: ${report.client.name}   ·   Юрист: ${lawyerName}   ·   ${day(new Date())}`);
  // Фирменная линия с выемкой под 45°, как разделитель в кабинете
  const ly = doc.y + 10;
  doc.moveTo(x, ly).lineTo(x + 28, ly).lineTo(x + 34, ly + 6).lineTo(x + 40, ly).lineTo(x + W, ly).lineWidth(1).strokeColor(BRONZE).stroke();
  doc.y = ly + 18;

  const p = report.period;
  const figures = p
    ? [['Отработано', hours(p.minutes)], ['На сумму', money(p.amount)], ['Выставлено', money(p.issued)], ['Оплачено', money(p.paid)]]
    : [['Отработано', hours(report.totals.minutes)], ['Не выставлено', money(report.totals.unbilled)], ['Ждёт оплаты', money(report.totals.owed)], ['Оплачено', money(report.totals.paid)]];
  const fy = doc.y;
  figures.forEach(([label, value], i) => {
    doc.font('regular').fontSize(8.5).fillColor(MUTED).text(label, x + (W / 4) * i, fy, { width: W / 4 - 8 });
    doc.font('bold').fontSize(12).fillColor(INK).text(value, x + (W / 4) * i, fy + 13, { width: W / 4 - 8 });
  });
  doc.y = fy + 36;

  if (p) {
    section('Что сделано');
    if (!p.entries.length) row('За этот месяц работ не записано');
    for (const e of p.entries) row(e.note || 'Работа по делу', e.paidApart ? `${hours(e.minutes)}   оплачена отдельно` : `${hours(e.minutes)}   ${money(e.amount)}`, `${day(e.date)} · ${e.matterTitle}`);
    if (p.meetings) row(`Проведено встреч: ${p.meetings}`);
    if (p.plan.deadlines.length || p.plan.meetings.length) {
      section(`Запланировано на ${monthName(p.plan.month)}`);
      for (const d of p.plan.deadlines) row(d.title, day(d.dueAt), d.matterTitle);
      for (const at of p.plan.meetings) row('Встреча с юристом', day(at));
    }
  }

  if (report.matters.length) {
    section('Дела');
    for (const m of report.matters) row(m.title, hours(m.minutes), `${m.status === 'active' ? 'идёт' : m.status === 'closed' ? 'закрыто' : 'ждёт согласия'} · ставка ${money(m.rate)} в час${m.hoursTo ? ` · потолок ${m.hoursTo} ч` : ''}`);
  }
  if (report.invoices.length) {
    section('Счета, которые ждут оплаты');
    for (const i of report.invoices) row(`Счёт № ${i.id} от ${day(i.createdAt)}`, money(i.amount), `${i.matterTitle} · ${STATUS[i.status] || i.status}`);
  }
  if (report.deadlines.length) {
    section('Ближайшие сроки');
    for (const d of report.deadlines) row(d.title, day(d.dueAt), d.matterTitle);
  }

  doc.moveDown(1.5).font('regular').fontSize(8.5).fillColor(MUTED).text('Сформировано в eMaslaXat. Суммы и часы — по записям дел на день формирования.', x, doc.y, { width: W });
  doc.end();
});

module.exports = { monthName, reportPdf, titleOf };
