/**
 * Ячейки ответа ИИ: вывод, пример, риски, шаги, «что проверить». Движок пока отдаёт текст с разметкой,
 * поэтому ячейки достаём из него; когда сервер пришлёт готовые blocks, они важнее разобранных.
 * Ничего не выдумываем: чего в тексте нет — того нет и в ячейках; нераспознанное остаётся в why.
 */
const AP = "[ʻ'‘’`ʼ]";
const LEVELS = [
  ['high', new RegExp(`^(?:🔴|\\*\\*(?:Опасно|Хавфли|Xavfli|Dangerous)\\.?\\*\\*\\.?)\\s*`, 'iu')],
  ['medium', new RegExp(`^(?:🟡|\\*\\*(?:Исправимо|Тузатса бўлади|Tuzatsa bo${AP}ladi|Fixable)\\.?\\*\\*\\.?)\\s*`, 'iu')],
  ['low', new RegExp(`^(?:🟢|\\*\\*(?:В порядке|Жойида|Joyida|Fine)\\.?\\*\\*\\.?)\\s*`, 'iu')],
];
const FIELDS = [
  ['where', /^(?:Где|Qayerda|Қаерда|Where)\s*:\s*/i],
  ['docs', /^(?:Документы|Hujjatlar|Ҳужжатлар|Documents)\s*:\s*/i],
  ['term', /^(?:Срок|Muddat|Муддат|Deadline)\s*:\s*/i],
  ['payment', new RegExp(`^(?:Плат[её]ж|To${AP}lov|Тўлов|Payment)\\s*:\\s*`, 'i')],
  ['basis', /^(?:Основание|Asos|Асос|Basis)\s*:\s*/i],
];
const HEAD = /^(?:\*\*[^*\n]{2,40}(?::\*\*|\*\*:)|#{1,4}\s+[^\n]{2,40})$/; // «**Радар:**», «**Схема действий:**», «**Harakatlar sxemasi:**»
const BULLET = /^\s*[-*•]\s+/;
const NUMBER = /^\s*\d+[.)]\s+/;
const EXAMPLE = /^(?:Например|Masalan|Масалан|For example)(?=[\s,:])/i;
// «**Факты, которые могли бы изменить вывод:**» + список: своя ячейка, заголовок оставляем как написала модель
const CHANGES = new RegExp(`измен|o${AP}zgar|ўзгар|chang`, 'i');
const INLINE_HEAD = /^\*{0,2}([^*\n:]{5,60}):\*{0,2}\s+(\S[\s\S]*)$/;
const UNVERIFIED = /по общей практике,?\s*проверьте:\s*([^\n]+)/i;

const riskOf = (line) => {
  const body = line.replace(BULLET, '');
  const level = LEVELS.find(([, mark]) => mark.test(body));
  if (!level) return null;
  const [what, threat, fix] = body.replace(level[1], '').split(/\s*(?:→|->)\s*/).map((x) => x.trim());
  // Elex пишет строку как «**Заголовок:** пояснение» без стрелок: заголовок — в «что», пояснение — без подписи
  const titled = !threat && what.match(/^\*\*([^*]+?):?\*\*:?\s+(\S.*)$/);
  if (titled) return { level: level[0], what: titled[1].trim(), text: titled[2].replace(/\*\*/g, '') };
  return what ? { level: level[0], what: what.replace(/\*\*/g, ''), ...(threat ? { threat } : {}), ...(fix ? { fix } : {}) } : null;
};

const stepOf = (line) => {
  const [title, ...parts] = line.replace(NUMBER, '').split(/\s*\|\s*/).map((x) => x.trim());
  const step = { title };
  parts.forEach((part) => {
    const field = FIELDS.find(([, label]) => label.test(part));
    if (field) step[field[0]] = part.replace(field[1], '');
    else step.title += ` | ${part}`; // незнакомое поле не теряем
  });
  return step;
};

export const parseElexText = (raw) => {
  const lines = String(raw || '').replace(/\r/g, '').trim().split('\n');
  const risks = [];
  let steps = [];
  const rest = [];
  let changes;
  for (let i = 0; i < lines.length; i += 1) {
    const end = (test) => { let j = i; while (j < lines.length && test.test(lines[j])) j += 1; return j; };
    const head = () => { // заголовок над разобранным списком — уже не нужен
      let k = rest.length - 1;
      while (k >= 0 && !rest[k].trim()) k -= 1;
      if (k >= 0 && HEAD.test(rest[k].trim())) rest.length = k;
    };
    if (BULLET.test(lines[i]) && riskOf(lines[i])) {
      const j = end(BULLET);
      const found = lines.slice(i, j).map(riskOf);
      if (found.every(Boolean)) { head(); risks.push(...found); i = j - 1; continue; }
    }
    if (!steps.length && NUMBER.test(lines[i]) && end(NUMBER) - i >= 2) {
      const j = end(NUMBER);
      head(); steps = lines.slice(i, j).map(stepOf); i = j - 1; continue;
    }
    if (!changes && HEAD.test(lines[i].trim()) && CHANGES.test(lines[i]) && BULLET.test(lines[i + 1] || '')) {
      i += 1;
      const j = end(BULLET);
      changes = { title: lines[i - 1].trim().replace(/\*\*|:/g, ''), items: lines.slice(i, j).map((x) => x.replace(BULLET, '').trim()) };
      i = j - 1; continue;
    }
    rest.push(lines[i]);
  }

  const blocks = {};
  let paragraphs = rest.join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const unverified = paragraphs.join('\n\n').match(UNVERIFIED);
  if (unverified) {
    blocks.unverified = unverified[1].replace(/[.\s]+$/, '').split(/\s*;\s*/).filter(Boolean);
    paragraphs = paragraphs.map((p) => p.replace(UNVERIFIED, '').trim()).filter(Boolean);
  }
  // Модель часто пишет вывод и объяснение одним абзацем: выводом берём первое предложение, остальное уходит в «почему».
  // Точка после «ст.», «п.», «ч.», «г.» предложение не заканчивает.
  const cut = (paragraphs[0] || '').length > 280 && paragraphs[0].match(/^(.{20,280}?[.!?])(?<!(?:^|[^\p{L}])(?:ст|пп|п|ч|г)\.)\s+(?=\p{Lu})/su);
  if (cut) paragraphs.splice(0, 1, cut[1], paragraphs[0].slice(cut[0].length));
  const first = paragraphs[0] || '';
  if (first && first.length <= 280 && !/^(?:[-*•>#]|\d+[.)])\s/.test(first) && !HEAD.test(first)) {
    blocks.verdict = first.replace(/^\*\*([^*]+)\*\*$/, '$1');
    paragraphs = paragraphs.slice(1);
  }
  // то же «что изменит вывод», но абзацем без списка: «**Факты, которые…:** текст»
  const inline = changes ? -1 : paragraphs.findIndex((p) => { const m = p.match(INLINE_HEAD); return m && CHANGES.test(m[1]); });
  if (inline >= 0) { const m = paragraphs[inline].match(INLINE_HEAD); changes = { title: m[1].trim(), items: [m[2].trim()] }; paragraphs.splice(inline, 1); }
  const example = paragraphs.findIndex((p) => EXAMPLE.test(p));
  if (example >= 0) { blocks.example = paragraphs[example]; paragraphs.splice(example, 1); }
  if (risks.length) blocks.risks = risks;
  if (steps.length) blocks.steps = steps;
  if (changes) blocks.changes = changes;
  if (paragraphs.length) blocks.why = paragraphs.join('\n\n');
  return blocks;
};

const list = (x) => (Array.isArray(x) ? x.filter((v) => v && (typeof v === 'string' || typeof v === 'object')) : undefined);

/** Радар двумя группами: угрозы (сначала опасные) и опора — сильные стороны человека, это не риск. */
export const riskGroups = (risks = []) => {
  const rank = (r) => (r.level === 'high' ? 0 : 1);
  return {
    threats: risks.filter((r) => r.level !== 'low').sort((a, b) => rank(a) - rank(b)),
    support: risks.filter((r) => r.level === 'low'),
  };
};

const plain = (x) => String(x || '').trim().toLowerCase().replace(/[\s.?!…:]+$/u, '').replace(/\s+/g, ' ');
/** Ответ целиком — тот же вопрос, что в ячейке уточнения: показываем его один раз, в ячейке. */
export const onlyAsks = (b) => Boolean(b?.clarify) && plain(b.verdict) === plain(b.clarify.question);

// Elex начинает ответ на неразборчивый вопрос строкой «Понял вопрос так: …» на языке ответа
const HEARD = /^[*_\s]*(?:Понял\S* (?:ваш )?вопрос так|Савол\S* шундай тушундим|Savol\S* shunday tushundim|I (?:read|understood) (?:the|your) question as)\s*:?[*_\s]*([^\n]+)\n*/iu;
/** Отделяет эту строку от ответа: { understood, text }. Без неё текст возвращается как был. */
export const splitHeard = (raw) => {
  const text = String(raw || '');
  const m = text.match(HEARD);
  return m ? { understood: m[1].replace(/[*_\s]+$/, ''), text: text.slice(m[0].length) } : { text };
};

/** Ячейки сообщения: разобранные из текста, поверх них — присланные сервером (битое поле просто пропускаем). */
export const blocksOf = (raw, sent) => {
  const heard = splitHeard(raw);
  const text = heard.text || String(raw || ''); // кроме этой строки ничего нет — показываем её как есть
  const s = sent && typeof sent === 'object' ? sent : {};
  // текст документа на ячейки не режем: его «Приложения» и расчёты — не шаги и не риски
  const [ready, ...paper] = typeof s.document?.docx === 'string' ? String(text).split('\n\n') : [];
  const blocks = ready ? { verdict: ready, why: paper.join('\n\n'), document: s.document } : parseElexText(text);
  ['verdict', 'why', 'example'].forEach((k) => { if (typeof s[k] === 'string' && s[k].trim()) blocks[k] = s[k]; });
  ['risks', 'steps', 'deadlines', 'unverified'].forEach((k) => { if (list(s[k])?.length) blocks[k] = list(s[k]); });
  // пример стоит своей ячейкой: второй раз в объяснении он не нужен
  if (blocks.example && blocks.why?.includes(blocks.example)) blocks.why = blocks.why.replace(blocks.example, () => '').replace(/\n{3,}/g, '\n\n').trim();
  // общий формат движка: ячейки пришли полями — порядок листа «вывод → шаги → почему → от чего зависит → разбор → действие»
  if (typeof s.why === 'string' && s.why.trim() && list(s.steps)?.length) blocks.byCells = true;
  if (heard.understood && heard.text) blocks.understood = heard.understood;
  ['understood', 'advice', 'depends', 'note', 'next'].forEach((k) => { if (typeof s[k] === 'string' && s[k].trim()) blocks[k] = s[k]; });
  if (blocks.steps) blocks.steps = blocks.steps.map((x) => (x && x.pay && !x.payment ? { ...x, payment: x.pay } : x));
  const sections = list(s.sections)?.filter((x) => typeof x.title === 'string' && typeof x.text === 'string');
  if (sections?.length) blocks.sections = sections;
  // next — тот же готовый шаг кнопкой под ответом: вторую такую же на листе не ставим
  if (!blocks.next && typeof s.action?.label === 'string' && s.action.label.trim()) blocks.action = { label: s.action.label.trim() };
  if (typeof s.clarify?.question === 'string' && list(s.clarify.options)?.length) blocks.clarify = { question: s.clarify.question, options: list(s.clarify.options).filter((o) => typeof o === 'string').slice(0, 5), ...(['url', 'text'].includes(s.clarify.input) && { input: s.clarify.input }) };
  if (typeof s.lawyer?.reason === 'string') blocks.lawyer = s.lawyer;
  // предложение с отказом заменяет обе готовые кнопки: двух одинаковых шагов под ответом не ставим
  if (typeof s.offer?.label === 'string' && s.offer.label.trim() && ['document', 'review', 'deadline', 'lawyer'].includes(s.offer.kind)) {
    blocks.offer = { kind: s.offer.kind, label: s.offer.label.trim(), known: typeof s.offer.known === 'string' ? s.offer.known : '', decline: typeof s.offer.decline === 'string' ? s.offer.decline : '', ...(/^\d{4}-\d{2}-\d{2}$/.test(s.offer.date || '') && { date: s.offer.date }) };
    delete blocks.action; delete blocks.next;
  }
  // длинный вопрос разбор режет на вывод и «почему» — собираем обратно, чтобы он не встал второй раз над ячейкой
  if (blocks.clarify && plain(text) === plain(blocks.clarify.question)) { blocks.verdict = blocks.clarify.question; delete blocks.why; }
  return blocks;
};

/**
 * Какой документ из «Составить документ» (/draft) подходит шагу. Только по русским словам:
 * сами документы там пока составляются по-русски. Нет подходящего — null, кнопки не будет.
 */
const DRAFTS = [['lawsuit', /исков|(?:^|[\s,(])иск(?=[\s,.)а-я]|$)/], ['claim', /претензи/], ['complaint', /жалоб/], ['receipt', /расписк/], ['lease', /аренд/], ['other', /заявлени/]];
export const draftKind = (step) => {
  const text = `${step?.title || ''} ${step?.docs || ''}`.toLowerCase();
  return (DRAFTS.find(([, word]) => word.test(text)) || [null])[0];
};
