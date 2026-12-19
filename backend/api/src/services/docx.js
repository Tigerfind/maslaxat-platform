const JSZip = require('jszip');

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
// Управляющие символы Word не открывает
const esc = (s) => s.replace(/[^\t -퟿-�\u{10000}-\u{10FFFF}]/gu, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const run = (text, style = '') => `<w:r>${style && `<w:rPr>${style}</w:rPr>`}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`;
const paragraph = (text, props = '', style = '') => `<w:p><w:pPr>${props}</w:pPr>${run(text, style)}</w:p>`;

/** Строка черновика → абзац: «> » шапка справа, «# » название, «## » раздел, остальное — текст. */
const line = (raw) => {
  const text = raw.trim();
  if (text.startsWith('> ')) return paragraph(text.slice(2), '<w:spacing w:after="0"/><w:ind w:left="5103"/>'); // 9 см
  if (text.startsWith('# ')) return paragraph(text.slice(2).toUpperCase(), '<w:keepNext/><w:spacing w:before="240" w:after="240"/><w:jc w:val="center"/>', '<w:b/>');
  if (text.startsWith('## ')) return paragraph(text.slice(3), '<w:keepNext/><w:spacing w:before="120"/><w:jc w:val="center"/>', '<w:b/>');
  if (/^(?:ПРОШУ|ТРЕБУЮ|ТРЕБУЕМ)\s*:?$/i.test(text)) return paragraph(text.toUpperCase(), '<w:keepNext/><w:jc w:val="center"/>', '<w:b/>');
  if (/^(?:\d+[.)]|[-–—•])\s|^(?:Дата|Подпись|Приложени)/i.test(text)) return paragraph(text, '<w:jc w:val="left"/>');
  return paragraph(text, '<w:ind w:firstLine="709"/><w:jc w:val="both"/>');
};

/** Черновик → DOCX по правилам делопроизводства: Times 12, поля 20/15/20/30 мм, номер страницы со второй. */
const toDocx = (body) => {
  const zip = new JSZip();
  // Пустая скобка [ФИО] — место для ручки, а не текст
  const filled = body.replace(/\[([^\]\n]{1,80})\]/g, '____________ ($1)');
  zip.file('[Content_Types].xml', `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/></Types>`);
  zip.file('_rels/.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
  zip.file('word/_rels/document.xml.rels', `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/></Relationships>`);
  zip.file('word/styles.xml', `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman" w:eastAsia="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="ru-RU"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="288" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`);
  zip.file('word/header1.xml', `${XML}<w:hdr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:hdr>`);
  zip.file('word/document.xml', `${XML}<w:document ${NS}><w:body>${filled.split('\n').filter((l) => l.trim()).map(line).join('')}<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="850" w:bottom="1134" w:left="1701" w:header="567" w:footer="567" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
};

module.exports = { toDocx };
