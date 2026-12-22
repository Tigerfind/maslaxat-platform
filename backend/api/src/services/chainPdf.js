const path = require('path');
const PDFDocument = require('pdfkit');

const font = (name) => path.join(__dirname, '../assets/fonts', `LiberationSans-${name}.ttf`);
const ART = require('../assets/chainArt.json');
const { toLatin } = require('../utils/uzLatin');
const INK = '#1C1B19', MUTED = '#6B665E', BRONZE = '#8A623C', RED = '#A23B2A', LINE = '#CFC7BA', PAPER = '#FBFAF7';

const WORDS = {
  ru: {
    proof: { drawn: 'Начертил юрист', document: 'Документ', scan: 'Прочитано с фото, сверьте', check: 'Вывод ИИ, проверьте', words: 'Только слова', missing: 'Документа нет' },
    state: { open: 'ждёт исполнения', done: 'исполнено', broken: 'нарушено' }, page: 'стр.', chain: 'Цепочка дела', board: 'Доска юриста', case: 'Цепь дела', sheets: 'листов', proven: (n, all) => `подтверждено документом ${n} из ${all}`,
    from: 'Из чего следует', due: 'срок', of: 'из', duties: 'Кто кому что должен', scheme: 'Схема дела', legend: 'Цвета нитей', sides: 'Цвета листов', amount: 'Сумма',
    drawnNote: 'Начерчено юристом на доске дела в eMaslaXat. Листы не сверены с документами автоматически.',
    note: 'Составлено ИИ eMaslaXat по материалам дела. Цитаты с пометкой «Документ» найдены в файлах программой. Перед подачей проверьте с юристом.',
  },
  uz: {
    proof: { drawn: 'Юрист чизган', document: 'Ҳужжат', scan: 'Расмдан ўқилди, солиштиринг', check: 'ИИ хулосаси, текширинг', words: 'Фақат сўз билан', missing: 'Ҳужжат йўқ' },
    state: { open: 'ижро кутилмоқда', done: 'бажарилди', broken: 'бузилди' }, page: 'бет', chain: 'Иш занжири', board: 'Юрист тахтаси', case: 'Иш занжири', sheets: 'варақлар', proven: (n, all) => `ҳужжат билан тасдиқланган: ${all} тадан ${n} таси`,
    from: 'Нимадан келиб чиқади', due: 'муддат', of: 'асос', duties: 'Ким кимга нима қарздор', scheme: 'Иш схемаси', legend: 'Иплар ранги', sides: 'Варақлар ранги', amount: 'Сумма',
    drawnNote: 'eMaslaXat иш тахтасида юрист чизган. Варақлар ҳужжатлар билан автоматик солиштирилмаган.',
    note: 'eMaslaXat ИИси иш материаллари асосида тузган. «Ҳужжат» белгили иқтибосларни дастур файллардан топган. Топширишдан олдин юрист билан текширинг.',
  },
  en: {
    proof: { drawn: 'Drawn by the lawyer', document: 'Document', scan: 'Read from a photo, please check', check: 'AI conclusion, please check', words: 'Words only', missing: 'No document' },
    state: { open: 'awaiting performance', done: 'performed', broken: 'breached' }, page: 'p.', chain: 'Case chain', board: 'Lawyer’s board', case: 'Case chain', sheets: 'sheets', proven: (n, all) => `backed by a document: ${n} of ${all}`,
    from: 'Follows from', due: 'due', of: 'from', duties: 'Who owes what to whom', scheme: 'Case map', legend: 'Thread colours', sides: 'Sheet colours', amount: 'Amount',
    drawnNote: 'Drawn by the lawyer on the eMaslaXat case board. The sheets are not checked against documents automatically.',
    note: 'Prepared by eMaslaXat AI from the case materials. Quotes marked “Document” were found in the files by the program. Check with a lawyer before filing.',
  },
};
const latin = (v) => (typeof v === 'string' ? toLatin(v) : typeof v === 'function' ? (...a) => toLatin(v(...a)) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, latin(x)])));
const wordsOf = (lang) => (lang === 'uzl' ? latin(WORDS.uz) : WORDS[lang] || WORDS.ru);

// ─── Схема: то, что человек видит на доске, одним большим листом ───
const KIND = { corp: '#5F7088', party: '#8A623C', money: '#5E7D4F', demand: '#B5553C', object: '#7A5C8E', miss: '#B23A2E', base: '#8F877B' };
const TONE = { ours: '#8A623C', doc: '#8A623C', drawn: '#8A623C', theirs: '#B5553C', neutral: '#5F7088', money: '#5E7D4F', object: '#7A5C8E', miss: '#B23A2E' };
const DASH = { object: [7, 6], miss: [2, 6] };
const say = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const rowsOf = (v, max) => String(v ?? '').split('\n', 2).map((r) => say(r, max)).join('\n');
const PATH = /^M[-\d., CL]+$/;
const num = (v) => (Number.isFinite(v) && Math.abs(v) <= 40000 ? v : null);

/** Схема приходит с экрана: места листов и ход нитей. Лист берём, только если он есть в деле, путь нити — только из чисел и команд M, C, L. */
const cleanScene = (scene, ids) => {
  const nodes = (Array.isArray(scene?.nodes) ? scene.nodes : []).slice(0, 200)
    .filter((n) => ids.has(n?.id) && num(n.x) !== null && num(n.y) !== null)
    .map((n) => ({ x: n.x, y: n.y, art: Object.hasOwn(ART, n.art) ? n.art : 'doc', color: TONE[n.tone] || BRONZE, tag: say(n.tag, 60), name: say(n.name, 160), sub: rowsOf(n.sub, 80) }));
  const links = (Array.isArray(scene?.links) ? scene.links : []).slice(0, 400)
    .filter((l) => KIND[l?.kind] && typeof l.d === 'string' && l.d.length < 400 && PATH.test(l.d))
    .map((l) => ({ kind: l.kind, d: l.d, label: num(l.x) !== null && num(l.y) !== null ? rowsOf(l.label, 60) : '', x: l.x, y: l.y, tip: typeof l.tip === 'string' && l.tip.length < 100 && PATH.test(l.tip) ? l.tip : '' }));
  const pairs = (list, colors) => (Array.isArray(list) ? list : []).filter((x) => colors[x?.key]).slice(0, 10).map((x) => ({ key: x.key, text: say(x.text, 60) }));
  return { nodes, links, legend: pairs(scene?.legend, KIND), sides: pairs(scene?.sides, TONE) };
};

const NODE = { w: 176, pic: 80, h: 190 };

const drawScheme = (doc, scene, { title, line, T }) => {
  const { nodes, links, legend, sides } = scene;
  const M = 40, head = 74, foot = 74;
  const x0 = Math.min(...nodes.map((n) => n.x)), y0 = Math.min(...nodes.map((n) => n.y)) - 24;
  const w = Math.max(...nodes.map((n) => n.x + NODE.w)) - x0, h = Math.max(...nodes.map((n) => n.y + NODE.h)) - y0;
  // Лист по размеру схемы, не меньше A4 поперёк: на экране буквы читаются, а печать уменьшит его сама
  const size = [Math.min(14000, Math.max(842, w + M * 2)), Math.min(14000, Math.max(595, h + M * 2 + head + foot))];
  const k = Math.min(1, (size[0] - M * 2) / w, (size[1] - M * 2 - head - foot) / h);
  doc.addPage({ size, margin: 0 });
  doc.rect(0, 0, ...size).fill(PAPER);
  doc.font('bold').fontSize(20).fillColor(INK).text(title, M, M, { width: size[0] - M * 2, height: 26, ellipsis: true, lineBreak: false });
  doc.font('regular').fontSize(11).fillColor(MUTED).text(line, M, M + 28, { lineBreak: false });
  doc.save().translate(M + (size[0] - M * 2 - w * k) / 2, M + head).scale(k).translate(-x0, -y0);
  links.forEach((l) => {
    doc.path(l.d).lineWidth(2.2).strokeColor(KIND[l.kind], 0.8);
    if (DASH[l.kind]) doc.dash(DASH[l.kind][0], { space: DASH[l.kind][1] });
    doc.stroke().undash();
    if (l.tip) doc.path(l.tip).lineWidth(2.2).strokeColor(KIND[l.kind], 0.8).stroke();
  });
  nodes.forEach((n) => {
    const cx = n.x + NODE.w / 2, cy = n.y + NODE.pic / 2;
    doc.circle(cx, cy, NODE.pic / 2).fillColor(PAPER, 1).fill();
    // сетка 24 → 50 pt вокруг центра; линия графитовая, цвет стороны — в ромбе, как на экране
    const [d, [gx, gy, r]] = ART[n.art];
    doc.save().translate(cx - 25, cy - 25).scale(50 / 24).lineCap('butt').lineJoin('miter').lineWidth(0.85);
    if (n.art === 'missing') doc.dash(1.8, { space: 1.4 });
    doc.path(d).strokeColor(INK, 1).stroke().undash();
    doc.path(`M${gx} ${gy - r}L${gx + r} ${gy}L${gx} ${gy + r}L${gx - r} ${gy}Z`).fillColor(n.color, 1).fill();
    doc.restore().opacity(1);
    let y = n.y + NODE.pic + 6;
    const put = (text, font, fs, color, rows) => {
      if (!text) return;
      doc.font(font).fontSize(fs);
      const height = Math.min(doc.heightOfString(text, { width: NODE.w - 8, align: 'center' }), doc.currentLineHeight(true) * rows);
      const tw = Math.min(doc.widthOfString(text), NODE.w - 8); // подложка: нить не перечёркивает название
      doc.rect(cx - tw / 2 - 2, y - 1, tw + 4, height).fillColor(PAPER, 0.92).fill().fillColor(color, 1);
      doc.text(text, n.x + 4, y, { width: NODE.w - 8, align: 'center', height: height + 1, ellipsis: true });
      y += height + 2;
    };
    put(n.tag, 'bold', 9.5, n.color, 1); put(n.name, 'regular', 13, INK, 3); put(n.sub, 'regular', 10, MUTED, 2);
  });
  links.filter((l) => l.label).forEach((l) => {
    doc.font('regular').fontSize(11);
    const rows = l.label.split('\n');
    rows.forEach((row, i) => {
      const tw = doc.widthOfString(row); const y = l.y + (i - (rows.length - 1) / 2) * 14;
      doc.rect(l.x - tw / 2 - 4, y - 8, tw + 8, 16).fillColor(PAPER, 0.92).fill();
      doc.fillColor(INK, 1).text(row, l.x - tw / 2, y - 6, { lineBreak: false });
    });
  });
  doc.restore();
  // Легенда: нити чертой своего цвета, листы — кружком
  const row = (name, list, colors, y, mark) => {
    if (!list.length) return;
    let x = M;
    doc.font('bold').fontSize(10.5).fillColor(INK).text(name, x, y, { lineBreak: false });
    x += doc.widthOfString(name) + 16;
    list.forEach((i) => {
      doc.font('regular').fontSize(10.5);
      const tw = doc.widthOfString(i.text);
      mark(x, y + 6, i.key, colors[i.key]);
      doc.fillColor(INK).text(i.text, x + 28, y, { lineBreak: false });
      x += tw + 48;
    });
  };
  const by = size[1] - M - 44;
  row(T.legend, legend, KIND, by, (x, y, key, c) => { doc.moveTo(x, y).lineTo(x + 22, y).lineWidth(2.4).strokeColor(c); if (DASH[key]) doc.dash(DASH[key][0] / 1.6, { space: DASH[key][1] / 1.6 }); doc.stroke().undash(); });
  row(T.sides, sides, TONE, by + 22, (x, y, key, c) => doc.path(`M${x + 11} ${y - 5}L${x + 16} ${y}L${x + 11} ${y + 5}L${x + 6} ${y}Z`).fillColor(c, 1).fill());
};

/** Цепочка дела на бумаге: звенья на нити, у каждого источник и из чего оно следует; в конце — кто кому что должен. scene — схема с экрана, встаёт первой. */
const chainPdf = ({ title, analysis, drawn = false, scene, lang = 'ru', board }) => new Promise((resolve, reject) => {
  const T = wordsOf(lang);
  const { proof: PROOF, state: STATE } = T;
  const placeOf = (e) => e.source && [e.source.name, e.source.page && `${T.page} ${e.source.page}`].filter(Boolean).join(', ');
  const chain = analysis?.chain || [];
  const map = scene && cleanScene(scene, new Set([...chain, ...(analysis?.parties || []), ...(board?.sheets || [])].map((x) => x.id)));
  const name = Object.fromEntries(chain.map((e, i) => [e.id, `${i + 1}. ${e.title}`]));
  const doc = new PDFDocument({ size: 'A4', margin: 48, autoFirstPage: false, info: { Title: `${T.chain} — ${title}` } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c)).on('end', () => resolve(Buffer.concat(chunks))).on('error', reject);
  doc.registerFont('regular', font('Regular')).registerFont('bold', font('Bold'));
  const today = new Date().toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' });
  const count = drawn ? `${T.board} · ${today} · ${T.sheets} ${chain.length}` : `${T.chain} · ${today} · ${T.proven(chain.filter((e) => e.proof === 'document').length, chain.length)}`;
  if (map?.nodes.length) drawScheme(doc, map, { title, line: `${T.scheme} · ${today}`, T });
  doc.addPage({ size: 'A4', margin: 48 });
  const left = 48, x = left + 26, W = doc.page.width - x - left, floor = doc.page.height - 60;
  const put = (text, { bold, size = 10, color = INK, gap = 2 } = {}) => { doc.font(bold ? 'bold' : 'regular').fontSize(size).fillColor(color).text(text, x, doc.y + gap, { width: W }); };
  const knot = (y, e) => {
    doc.save().rotate(45, { origin: [left + 6, y] }).rect(left + 2.5, y - 3.5, 7, 7).lineWidth(1.2);
    if (e.proof === 'document') doc.fillAndStroke(BRONZE, BRONZE); else doc.strokeColor(e.proof === 'missing' ? RED : BRONZE).stroke();
    doc.restore();
  };

  doc.font('bold').fontSize(18).fillColor(INK).text(title, left, doc.y, { width: W + 26 });
  doc.font('regular').fontSize(10).fillColor(MUTED).text(count, left, doc.y + 4);
  doc.y += 18;

  chain.forEach((e, i) => {
    const lines = [
      e.date && [e.date, { size: 9, color: MUTED, gap: 0 }],
      [name[e.id], { bold: true, size: 11.5, gap: e.date ? 1 : 0 }],
      e.duty && [`${[e.duty.who, e.duty.to].filter(Boolean).join(' → ')}${e.duty.due ? `, ${T.due}: ${e.duty.due}` : ''} — ${STATE[e.duty.state] || STATE.open}`, { color: e.duty.state === 'broken' ? RED : BRONZE }],
      e.text && [e.text, {}],
      e.amount && [`${T.amount}: ${e.amount}`, { size: 9 }],
      ...e.from.map((f) => [`${T.from}: ${name[f.id]}${f.why ? ` — ${f.why}` : ''}`, { size: 9, color: MUTED }]),
      e.quote && [`«${e.quote}»`, { size: 9 }],
      [[PROOF[e.proof], placeOf(e)].filter(Boolean).join(': '), { size: 9, color: e.proof === 'missing' ? RED : MUTED }],
    ].filter(Boolean);
    const need = lines.reduce((h, [text, o]) => h + doc.font(o.bold ? 'bold' : 'regular').fontSize(o.size || 10).heightOfString(text, { width: W }) + (o.gap ?? 2), 0);
    if (doc.y + Math.min(need, 600) > floor) doc.addPage({ size: 'A4', margin: 48 });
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
    if (doc.y > floor - 120) doc.addPage({ size: 'A4', margin: 48 });
    doc.font('bold').fontSize(13).fillColor(INK).text(T.duties, left, doc.y + 6);
    duties.forEach((e) => {
      if (doc.y > floor - 50) doc.addPage({ size: 'A4', margin: 48 });
      doc.font('bold').fontSize(10).fillColor(INK).text(`${[e.duty.who, e.duty.to].filter(Boolean).join(' → ')}: ${e.title}`, left, doc.y + 9, { width: W + 26 });
      doc.font('regular').fontSize(9).fillColor(e.duty.state === 'broken' ? RED : MUTED).text([e.duty.due && `${T.due}: ${e.duty.due}`, STATE[e.duty.state] || STATE.open, e.from.map((f) => name[f.id]).join('; ') && `${T.of}: ${e.from.map((f) => name[f.id]).join('; ')}`].filter(Boolean).join(' · '), left, doc.y + 1, { width: W + 26 });
    });
  }
  if (doc.y > floor - 30) doc.addPage({ size: 'A4', margin: 48 });
  doc.font('regular').fontSize(8.5).fillColor(MUTED).text(drawn ? T.drawnNote : T.note, left, doc.y + 18, { width: W + 26 });
  doc.end();
});

/** Отдать файл на языке экрана: имя — его словами, для старых программ — латиницей. body.scene — схема с экрана. */
const sendChain = async (res, item, { scene, lang } = {}) => {
  const T = wordsOf(lang);
  const buffer = await chainPdf({ title: item.title, drawn: item.drawn, board: item.board, analysis: require('./caseWords').inWords(item.analysis, lang), scene, lang });
  res.set({ 'Content-Type': 'application/pdf', 'Cache-Control': 'private, no-store', 'Content-Disposition': `attachment; filename="case-chain.pdf"; filename*=UTF-8''${encodeURIComponent(`${item.drawn ? T.board : T.case} — ${item.title}.pdf`)}` });
  res.send(buffer);
};

module.exports = { chainPdf, sendChain };
