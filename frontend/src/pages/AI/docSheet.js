/**
 * Документ из ответа ИИ → лист, который правят на месте. Сервер отдаёт только текст ответа и готовый Word,
 * поэтому сам лист достаём из текста: вывод, «---», документ, «---», примечания.
 */
const GAP = /\[_{2,}\s*(?:\(([^\]\n]+)\))?\s*\]/g;
const FILL_LIST = /^\*\*(?:Заполните|Тўлдиринг|To.ldiring|Fill in)\s*:?\*\*/i; // перечень пустых мест: на листе они видны сами
const HINT_MAX = 72; // место под номер: подсказку длиннее 80 знаков сервер за пустое место не считает

/** Строки листа из текста документа: пустые места получают имена, звёздочки разметки уходят. */
export const sheetBody = (body) => {
  // ИНН продавца и ИНН покупателя приходят с одной подсказкой: нумеруем, иначе вписанное в одно место встанет в оба
  const seen = {};
  const named = String(body || '').replace(GAP, (gap, hint) => {
    let name = (hint || '…').trim().replace(/[[\]]/g, '');
    if (name.length > HINT_MAX) name = `${name.slice(0, HINT_MAX - 1)}…`;
    seen[name] = (seen[name] || 0) + 1;
    return `[${name}${seen[name] > 1 ? ` · ${seen[name]}` : ''}]`;
  });
  return named.split('\n').map((line) => line.replace(/\*\*/g, '').trim()).filter(Boolean).join('\n');
};

export const docSheet = (raw) => {
  const text = String(raw || '').replace(/\r/g, '');
  const parts = text.split(/\n\s*---\s*\n/);
  const body = parts.length > 1 ? parts.slice(1, Math.max(2, parts.length - 1)).join('\n') : text.split(/\n\s*\n/).slice(1).join('\n');
  const tail = parts.length > 2 ? parts[parts.length - 1] : '';
  return {
    body: sheetBody(body),
    notes: tail.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p && !FILL_LIST.test(p)).join('\n\n'),
  };
};

/** Подсказка без служебного номера. */
export const hintOf = (name) => name.replace(/ · \d+$/, '');

/**
 * Одинаковые места заполняются вместе: «наименование автосервиса» в шапке и в тексте вписывают один раз.
 * Повтор («имя · 2») берёт значение первого, пока человек не вписал в него своё — тогда он сам по себе.
 */
export const shared = (values, names) => names.reduce((out, name) => {
  const first = hintOf(name);
  return name !== first && values[name] === undefined && values[first]?.trim() ? { ...out, [name]: values[first] } : out;
}, { ...values });

/** Незаполненные места → линейка для ручки; номер в файл не попадает. */
export const forFile = (body, values) => body.replace(/\[([^\]\n]{1,80})\]/g, (gap, name) => (values[name]?.trim() ? gap : `____________ (${hintOf(name)})`));

/** Правка одного куска строки: куски чередуются «текст, подсказка, текст…». text = null убирает пустое место. */
export const editLine = (body, row, part, text) => body.split('\n').flatMap((line, i) => {
  if (i !== row) return [line];
  const [, mark, rest] = line.match(/^((?:>|#{1,2}) )?([\s\S]*)$/);
  const parts = rest.split(/\[([^\]\n]{1,80})\]/);
  if (text === null) parts.splice(part - 1, 3, `${parts[part - 1]}${parts[part + 1]}`);
  else parts[part] = text;
  const joined = parts.map((x, n) => (n % 2 ? `[${x}]` : x)).join('');
  return joined.split('\n').map((x) => x.trim()).filter(Boolean).map((x, n) => (n ? x : `${mark || ''}${x}`));
}).join('\n');
