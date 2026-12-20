import { shared, docSheet, editLine, forFile } from './docSheet';
import { leftIn, readEdits } from './DocPaper';

const long = 'наименование и реквизиты накладной, счёта-фактуры или иного документа о передаче товара';
const answer = `Готово: претензия.\n\n---\n\nООО «Бета»  \nИНН: [____ (ИНН)]  \n\nОт: ООО «Альфа»  \nИНН: [____ (ИНН)]\n\n# ПРЕТЕНЗИЯ\n\n**ТРЕБУЕМ:**\n\nПоставка: [____ (${long})].\n\n---\n\n**Заполните:** ИНН.\n\n**Обратите внимание:**\n\n— Приложите выписку.`;

describe('docSheet', () => {
  const { body, notes } = docSheet(answer);
  it('отделяет документ от вывода и примечаний', () => {
    expect(body.split('\n')[0]).toBe('ООО «Бета»');
    expect(body).toContain('# ПРЕТЕНЗИЯ\nТРЕБУЕМ:');
    expect(body).not.toMatch(/Готово|Заполните|\*\*|---/);
    expect(notes).toBe('**Обратите внимание:**\n\n— Приложите выписку.');
  });
  it('одинаковые подсказки разводит, длинные укорачивает до понятных серверу', () => {
    expect(body).toContain('ИНН: [ИНН]');
    expect(body).toContain('ИНН: [ИНН · 2]');
    expect(body.match(/\[([^\]]+)\]/g).every((x) => x.length <= 82)).toBe(true);
  });
  it('в файл уходит линейка без номера', () => {
    expect(forFile('ИНН: [ИНН · 2], [адрес]', { адрес: 'Ташкент' })).toBe('ИНН: ____________ (ИНН), [адрес]');
  });
  it('правит кусок строки, делит её и убирает пустое место', () => {
    expect(editLine('# ИСК\nСрок [дней] со дня', 1, 2, ' с даты')).toBe('# ИСК\nСрок [дней] с даты');
    expect(editLine('## Раз', 0, 0, 'Раз\nДва')).toBe('## Раз\nДва');
    expect(editLine('Срок [дней] до [даты].', 0, 1, null)).toBe('Срок  до [даты].');
    expect(editLine('Раз\nДва', 0, 0, '')).toBe('Два');
  });
  it('без разделителей документ — всё после первого абзаца', () => {
    expect(docSheet('Готово.\n\nТекст [____ (имя)]').body).toBe('Текст [имя]');
  });
});

describe('черновик листа', () => {
  it('подходит только своему документу: правки из другой беседы не подставляются', () => {
    const { body } = docSheet(answer);
    const all = leftIn(answer, 'k');
    sessionStorage.setItem('k', JSON.stringify({ from: body, body, values: { ИНН: '123' } }));
    expect(leftIn(answer, 'k')).toBe(all - 2); // ИНН стоит в документе дважды: вписали один раз — закрыты оба
    sessionStorage.setItem('k', JSON.stringify({ from: 'другой документ', body: 'чужой', values: {} }));
    expect(readEdits('k', body)).toBeNull();
    expect(leftIn(answer, 'k')).toBe(all);
  });
});

test('одинаковые места заполняются вместе, пока в повтор не вписали своё', () => {
  const names = ['ИНН', 'ИНН · 2', 'адрес'];
  expect(shared({ ИНН: '123' }, names)).toEqual({ ИНН: '123', 'ИНН · 2': '123' });
  expect(shared({ ИНН: '123', 'ИНН · 2': '456' }, names)['ИНН · 2']).toBe('456');
  expect(shared({ ИНН: '123', 'ИНН · 2': '' }, names)['ИНН · 2']).toBe(''); // стёрли подставленное — остаётся пустым
  expect(shared({ 'ИНН · 2': '456' }, names)).toEqual({ 'ИНН · 2': '456' });
});
