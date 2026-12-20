import { describe, expect, it } from 'vitest';
import { blocksOf, draftKind, onlyAsks, parseElexText, riskGroups, splitHeard } from './answerBlocks';

describe('parseElexText', () => {
  it('русский ответ Elex: вывод, пример, радар со стрелками 2 / 1 / 0, схема действий, «проверьте»', () => {
    const b = parseElexText([
      'Да, увольнение незаконно.',
      'Работодатель обязан рассчитаться в день увольнения (ст. 161 ТК).',
      'Например, продавца уволили устно, и он вернул долг через инспекцию.',
      '**Радар:**\n- 🔴 пропуск срока → суд откажет → подать до 30 декабря\n- 🟡 нет приказа → скажут, что ушли сами\n- 🟢 есть переписка',
      '**Схема действий:**\n1. Потребуйте расчёт | Где: у работодателя | Документы: заявление | Срок: сегодня | Платёж: бесплатно | Основание: ст. 161 ТК РУз\n2. Подайте жалобу | Где: инспекция',
      'По общей практике, проверьте: размер пени; подсудность.',
    ].join('\n\n'));
    expect(b.verdict).toBe('Да, увольнение незаконно.');
    expect(b.example).toMatch(/^Например/);
    expect(b.risks).toEqual([
      { level: 'high', what: 'пропуск срока', threat: 'суд откажет', fix: 'подать до 30 декабря' },
      { level: 'medium', what: 'нет приказа', threat: 'скажут, что ушли сами' },
      { level: 'low', what: 'есть переписка' },
    ]);
    expect(b.steps[0]).toEqual({ title: 'Потребуйте расчёт', where: 'у работодателя', docs: 'заявление', term: 'сегодня', payment: 'бесплатно', basis: 'ст. 161 ТК РУз' });
    expect(b.steps[1]).toEqual({ title: 'Подайте жалобу', where: 'инспекция' });
    expect(b.unverified).toEqual(['размер пени', 'подсудность']);
    expect(b.why).toBe('Работодатель обязан рассчитаться в день увольнения (ст. 161 ТК).'); // заголовки списков ушли вместе со списками
  });

  it('нынешний ответ сервера: радар словами и шаги без заголовка', () => {
    const b = parseElexText('**Нет, так нельзя.**\n\nПочему.\n\n**Радар:**\n- **Опасно.** долг растёт → пеня\n- **В порядке.** договор подписан\n\n1. Напишите претензию.\n2. Подайте иск.\n\nЗагрузите: договор.');
    expect(b.verdict).toBe('Нет, так нельзя.');
    expect(b.risks.map((r) => r.level)).toEqual(['high', 'low']);
    expect(b.steps.map((s) => s.title)).toEqual(['Напишите претензию.', 'Подайте иск.']);
    expect(b.why).toBe('Почему.\n\nЗагрузите: договор.');
  });

  it('узбекский: латиница и кириллица', () => {
    const lat = parseElexText("Ha, mumkin.\n\n**Harakatlar sxemasi:**\n1. Ariza yozing | Qayerda: ish beruvchi | Hujjatlar: ariza | Muddat: bugun | To'lov: bepul | Asos: MK 161-modda\n2. Sudga murojaat qiling | Toʻlov: yoʻq");
    expect(lat.steps[0]).toEqual({ title: 'Ariza yozing', where: 'ish beruvchi', docs: 'ariza', term: 'bugun', payment: 'bepul', basis: 'MK 161-modda' });
    expect(lat.steps[1].payment).toBe('yoʻq');
    const cyr = parseElexText('Ҳа, мумкин.\n\n- **Хавфли.** муддат ўтади → суд рад этади\n\n1. Ариза ёзинг | Қаерда: иш берувчи | Ҳужжатлар: ариза | Муддат: бугун | Тўлов: бепул | Асос: 161-модда\n2. Судга боринг');
    expect(cyr.risks).toEqual([{ level: 'high', what: 'муддат ўтади', threat: 'суд рад этади' }]);
    expect(cyr.steps[0]).toMatchObject({ where: 'иш берувчи', docs: 'ариза', term: 'бугун', payment: 'бепул', basis: '161-модда' });
  });

  it('нераспознанный и битый текст не теряется', () => {
    const odd = '- просто список\n- без меток\n\n1. Один пункт | Кому: соседу';
    const b = parseElexText(odd);
    expect(b.verdict).toBeUndefined();
    expect(b.risks).toBeUndefined();
    expect(b.steps).toBeUndefined();
    expect(b.why).toBe(odd);
    expect(parseElexText('')).toEqual({});
    expect(parseElexText('1. Шаг | Кому: суду\n2. Второй').steps[0].title).toBe('Шаг | Кому: суду');
  });
});

describe('длинный первый абзац', () => {
  it('выводом берётся первое предложение, «ст.» его не обрывает', () => {
    const long = `По ст. 93 ЖК хозяин не может требовать съезда за неделю. ${'Договор расторгается только судом. '.repeat(12)}`.trim();
    const b = parseElexText(`${long}\n\n**Что делать:**\n1. Напишите хозяину.\n2. Подайте иск.`);
    expect(b.verdict).toBe('По ст. 93 ЖК хозяин не может требовать съезда за неделю.');
    expect(b.why).toContain('Договор расторгается только судом.');
    expect(b.steps).toHaveLength(2);
  });
});

describe('riskGroups', () => {
  it('опасное первым, опора отдельной группой, строка из двух частей остаётся без «как закрыть»', () => {
    const { risks } = parseElexText(['Вывод по делу.', '', '**Радар**',
      '- 🟡 Пункт об одностороннем отказе → договор может прекратиться раньше года → проверьте формулировку.',
      '- 🟢 Нет долгов и нарушений → сильная позиция → продолжайте платить с подтверждением.',
      '- 🔴 Самовольная смена замков → потеря доступа и имущества → сохраните договор и чеки.',
      '- 🟡 Довод арендодателя: «я собственник» → право собственности не отменяет действующий договор.'].join('\n'));
    const g = riskGroups(risks);
    expect(g.threats.map((r) => r.level)).toEqual(['high', 'medium', 'medium']);
    expect(g.threats[1].what).toBe('Пункт об одностороннем отказе');
    expect(g.threats[2].fix).toBeUndefined();
    expect(g.support).toHaveLength(1);
    expect(riskGroups()).toEqual({ threats: [], support: [] });
    // заголовок «## Что сделать» над разобранным списком не остаётся вторым в тексте
    expect(parseElexText('Вывод.\n\nПочему так.\n\n## Что сделать\n1. Раз.\n2. Два.').why).toBe('Почему так.');
  });
});

describe('blocksOf', () => {
  it('ответ, равный вопросу уточнения, не показывается второй раз', () => {
    const clarify = { question: 'Был ли приказ об увольнении?', options: ['Да', 'Нет'] };
    expect(onlyAsks(blocksOf('  был ли приказ об увольнении ', { clarify }))).toBe(true);
    expect(onlyAsks(blocksOf('Уволить за неделю нельзя.', { clarify }))).toBe(false);
    expect(onlyAsks(blocksOf('Был ли приказ об увольнении?', {}))).toBe(false);
    const long = `${'Уточните, пожалуйста, обстоятельства. '.repeat(9)}Был ли приказ?`;
    const b = blocksOf(long, { clarify: { question: long, options: ['Да', 'Нет'] } });
    expect(onlyAsks(b)).toBe(true);
    expect(b.why).toBeUndefined();
  });

  it('блоки сервера важнее разобранных, битые поля пропускаются', () => {
    const b = blocksOf('Да.\n\nПочему.', { verdict: 'Нет.', risks: 'сломано', steps: [null], clarify: { question: 'Был приказ?', options: ['Да', 'Нет', 5] }, lawyer: { reason: 'Срок короткий' }, deadlines: [{ date: '2026-12-30', what: 'иск' }] });
    expect(b.verdict).toBe('Нет.');
    expect(b.risks).toBeUndefined();
    expect(b.steps).toBeUndefined();
    expect(b.clarify).toEqual({ question: 'Был приказ?', options: ['Да', 'Нет'] });
    expect(b.lawyer.reason).toBe('Срок короткий');
    expect(b.deadlines).toHaveLength(1);
    expect(b.why).toBe('Почему.');
  });
});

describe('draftKind', () => {
  it('подбирает вид документа по словам шага, без подходящих слов — null', () => {
    expect(draftKind({ title: 'Обратитесь в суд', docs: 'иск, приказ' })).toBe('lawsuit');
    expect(draftKind({ title: 'Подайте жалобу в инспекцию' })).toBe('complaint');
    expect(draftKind({ title: 'Направьте претензию продавцу' })).toBe('claim');
    expect(draftKind({ title: 'Потребуйте расчёт', docs: 'заявление в двух экземплярах' })).toBe('other');
    expect(draftKind({ title: 'Соберите выписки по карте' })).toBeNull();
    expect(draftKind({ title: 'Поищите переписку' })).toBeNull(); // «поИСКать» — не иск
  });
});

test('«что изменит вывод» со списком — своя ячейка, в «почему» не попадает', () => {
  const b = parseElexText('Уволить без предупреждения нельзя.\n\nРаботодатель обязан предупредить письменно.\n\n**Факты, которые могли бы изменить вывод:**\n- был срочный договор\n- вы на испытательном сроке');
  expect(b.changes).toEqual({ title: 'Факты, которые могли бы изменить вывод', items: ['был срочный договор', 'вы на испытательном сроке'] });
  expect(b.why).toBe('Работодатель обязан предупредить письменно.');
});

test('«что изменит вывод» абзацем без списка — тоже своя ячейка', () => {
  const b = parseElexText('Уволить без предупреждения нельзя.\n\nРаботодатель обязан предупредить письменно.\n\n**Факты, которые могут изменить вывод:** срочный договор или испытательный срок.');
  expect(b.changes).toEqual({ title: 'Факты, которые могут изменить вывод', items: ['срочный договор или испытательный срок.'] });
  expect(b.why).toBe('Работодатель обязан предупредить письменно.');
});

test('строка радара «**Заголовок:** пояснение» — без звёздочек, пояснение без подписи', () => {
  const { risks } = parseElexText('Вывод.\n\n- 🔴 **Самовольное выселение:** смена замков не заменяет суд.\n- 🟢 **Оплата** → квитанции');
  expect(risks[0]).toEqual({ level: 'high', what: 'Самовольное выселение', text: 'смена замков не заменяет суд.' });
  expect(risks[1].what).toBe('Оплата');
});

test('следующий шаг: next заменяет action, без next остаётся action', () => {
  expect(blocksOf('Вывод.', { next: 'Составь претензию', action: { label: 'Составь иск' } })).toMatchObject({ next: 'Составь претензию' });
  expect(blocksOf('Вывод.', { next: 'Составь претензию', action: { label: 'Составь иск' } }).action).toBeUndefined();
  expect(blocksOf('Вывод.', { next: null, action: { label: 'Составь иск' } }).action).toEqual({ label: 'Составь иск' });
});

test('строка «Понял вопрос так» уходит в свою ячейку: выводом остаётся сам ответ, дважды она не стоит', () => {
  for (const line of ['Саволни шундай тушундим: эр алимент тўламайди.', '**Понял вопрос так:** муж не платит алименты.', '**Понял вопрос так: муж не платит алименты.**', 'Savolni shunday tushundim: er aliment toʻlamaydi.']) {
    const b = blocksOf(`${line}\n\nДа, долг взыщут.\n\nПодайте заявление.`);
    expect(b.verdict).toBe('Да, долг взыщут.');
    expect(b.understood).toMatch(/алимент.*[.]$|aliment.*[.]$/);
  }
  expect(blocksOf('Понял вопрос так: из текста.\n\nДа.', { understood: 'С сервера' })).toMatchObject({ understood: 'С сервера', verdict: 'Да.' });
  expect(splitHeard('Понял вопрос так: ещё пишется')).toEqual({ understood: 'ещё пишется', text: '' });
  expect(blocksOf('Понял вопрос так: и всё').verdict).toBeTruthy();
  expect(splitHeard('Да, можно.')).toEqual({ text: 'Да, можно.' });
});

test('предложение с отказом заменяет кнопку действия и следующий шаг', () => {
  const b = blocksOf('Вывод.', { verdict: 'Вывод.', next: 'Составь претензию', action: { label: 'Составь претензию' }, offer: { kind: 'document', label: 'Составить претензию', known: 'Сумма уже есть', decline: 'Не сейчас' } });
  expect(b.offer).toEqual({ kind: 'document', label: 'Составить претензию', known: 'Сумма уже есть', decline: 'Не сейчас' });
  expect(b.next).toBeUndefined();
  expect(b.action).toBeUndefined();
  expect(blocksOf('Вывод.', { verdict: 'Вывод.', offer: { kind: 'pay', label: 'Купить' } }).offer).toBeUndefined();
});

test('пример показан один раз: из присланного объяснения он уходит в свою ячейку', () => {
  const example = 'For example, a debt was to be repaid on March 1.';
  const b = blocksOf(`The period is 3 years.\n\nUnder Article 150 it is three years.\n\n${example}`, { why: `Under Article 150 it is three years.\n\n${example}\n\nThe court accepts the claim.` });
  expect(b.example).toBe(example);
  expect(b.why).toBe('Under Article 150 it is three years.\n\nThe court accepts the claim.');
});
