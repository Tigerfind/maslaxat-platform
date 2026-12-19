import { askPoints, langOf, radarWords, wantsFiles, stripMarkdown } from './aiFormat';
import { caseTitleFrom, looksLikeDispute, sentencesOf, shapeAnswer, quoteFor } from './aiFormat';

test('stripMarkdown сохраняет текст и удаляет разметку', () => {
  expect(stripMarkdown('## **Договор**: [источник](https://lex.uz)')).toBe('Договор: источник');
});

test('досье предлагается для спора, а не для общего вопроса', () => {
  expect(looksLikeDispute(['Какой срок исковой давности?'])).toBe(false);
  expect(looksLikeDispute(['Меня уволили 12 декабря и не платят зарплату 3 000 000 сум'])).toBe(true);
  expect(looksLikeDispute(['Посмотрите файл\n\n📎 Прикреплено: договор.pdf'])).toBe(true);
  // длинная беседа из несвязанных общих вопросов — не спор: судим по последнему
  expect(looksLikeDispute(['Как развестись с женой, если она против и есть двое детей и общая квартира в ипотеке на 300 000 000 сум?', 'what shall I do first when I hit another car?'])).toBe(false);
  expect(caseTitleFrom('Уволили без приказа. Что делать?')).toBe('Уволили без приказа');
  expect(caseTitleFrom('а'.repeat(90)).length).toBe(58);
});

describe('оформление ответа ИИ', () => {
  const ANSWER = 'Растаможка в Узбекистане включает уплату таможенной пошлины, НДС и акцизов, размеры которых зависят от категории товара. Срок подачи декларации — 15 календарных дней со дня представления товаров (ст. 261 ТамК РУз). Часто упускают сроки и последствия их пропуска. Для растаможки нужно: 1) подать декларацию в таможню, 2) оплатить таможенные платежи, 3) получить товар. Обратитесь в таможенный орган по месту ввоза, до 15 дней с момента представления груза. Если срок пропущен — возможны штрафы и пени. Уточните: какие товары вы ввозите, их таможенную стоимость и код ТН ВЭД.';
  const LAW = { ref: 'ст. 261 ТамК РУз', text: 'Статья 261. Срок подачи таможенной декларации\n\nТаможенная декларация подается не позднее 15 календарных дней со дня представления товаров таможенному органу. Декларант вправе подать декларацию до прибытия товаров.' };

  it('«ст. 261» не рвёт фразу', () => {
    expect(sentencesOf(ANSWER)).toHaveLength(7);
  });

  it('вывод жирным, шаги списком, оговорки курсивом, вопрос с подписью; слова те же', () => {
    const out = shapeAnswer(ANSWER);
    expect(out.startsWith('**Растаможка в Узбекистане')).toBe(true);
    expect(out).toContain('Для растаможки нужно:\n\n1. Подать декларацию в таможню\n2. Оплатить таможенные платежи\n3. Получить товар');
    expect(out).toContain('*Часто упускают сроки и последствия их пропуска.*');
    expect(out).toContain('*Если срок пропущен — возможны штрафы и пени.*');
    expect(out).toContain('**Уточните:** какие товары');
    const words = (s) => s.toLowerCase().replace(/[^a-zа-яё0-9]+/g, ' ').trim();
    expect(words(out)).toBe(words(ANSWER));
  });

  it('дословная цитата статьи встаёт после фразы со ссылкой и взята из текста статьи', () => {
    const out = shapeAnswer(ANSWER, [LAW]);
    const quote = 'Таможенная декларация подается не позднее 15 календарных дней со дня представления товаров таможенному органу.';
    expect(LAW.text).toContain(quote);
    expect(out).toContain(`(ст. 261 ТамК РУз).\n\n> «${quote}»\n> — ст. 261 ТамК РУз`);
  });

  it('цитаты нет, когда статья не про то', () => {
    expect(quoteFor('Срок подачи декларации — 15 календарных дней (ст. 261 ТамК РУз).', { ref: 'ст. 261 ТамК РУз', text: 'Настоящий Кодекс регулирует отношения в области таможенного дела. Иные вопросы решаются законодательством.' })).toBeNull();
  });

  it('ответ со своей разметкой и короткий ответ не трогаем', () => {
    const marked = '**Да, можно.**\n\n1. Подайте заявление\n2. Ждите ответа';
    expect(shapeAnswer(marked)).toBe(marked);
    expect(shapeAnswer('Да, можно. Подайте заявление.')).toBe('Да, можно. Подайте заявление.');
    expect(shapeAnswer('В 2024 г. ставка была 12%. Купили 3) штуки и 5) ящиков товара. Это всё.')).not.toContain('1. ');
  });

  it('уточнения ИИ становятся пунктами заготовки ответа', () => {
    expect(askPoints(ANSWER)).toEqual(['Какие товары вы ввозите', 'Их таможенную стоимость', 'Код ТН ВЭД']);
    expect(askPoints('Срок — 15 дней. Подайте декларацию.')).toEqual([]);
  });

  it('просьба о документах — отдельно от уточнений', () => {
    const text = 'Без приказа вывод неполный.\nЗагрузите: приказ об увольнении, трудовой договор.';
    expect(wantsFiles(text)).toBe('приказ об увольнении, трудовой договор');
    expect(askPoints(text)).toEqual([]);
    expect(wantsFiles(ANSWER)).toBe('');
  });

  it('радар рисков: кружок становится словом, текст пункта цел', () => {
    const text = '**Радар:**\n- 🔴 Нет доверенности → спор о полномочиях\n- 🟢 Договор письменный';
    expect(radarWords(text, ['Опасно', 'Исправимо', 'В порядке'])).toBe('**Радар:**\n- **Опасно.** Нет доверенности → спор о полномочиях\n- **В порядке.** Договор письменный');
  });

  it('язык ответа узнаётся по тексту', () => {
    expect(langOf('Срок подачи декларации — 15 дней (ст. 261 ТамК РУз).')).toBe('ru');
    expect(langOf('Декларация топшириш муддати 15 кун, бунинг учун божхонага мурожаат қилинг.')).toBe('uz');
    expect(langOf('Deklaratsiya topshirish muddati 15 kun, buning uchun bojxonaga murojaat qiling.')).toBe('uzl');
    expect(langOf('First, stop the car and call the traffic police (ст. 12 КоАО РУз).')).toBe('en');
  });
});

test('уточнения достаются и из узбекского, и из английского ответа', () => {
  expect(askPoints('Maʼlumot yetarli emas. Aniqlashtiring: ishdan boʻshatilgan sana va qarz miqdori.')).toEqual(['Ishdan boʻshatilgan sana', 'Qarz miqdori']);
  expect(askPoints('Not enough details. Please clarify: the dismissal date and the amount owed.')).toEqual(['The dismissal date', 'The amount owed']);
});
