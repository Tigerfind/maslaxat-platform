import { lawNumber, markCites } from './MarkdownMessage';

test('only articles whose text we hold become citation links', () => {
  expect(lawNumber('ст. 13 «О защите прав потребителей»')).toBe('13');
  expect(markCites('По ст. 13 Закона и ст. 150 ГК, срок 10 дней (ст. 18 ЗоЗПП), часть 135.', ['13', '150']))
    .toBe('По [ст. 13](#law-13) Закона и [ст. 150](#law-150) ГК, срок 10 дней (ст. 18 ЗоЗПП), часть 135.');
  expect(markCites('ст. 1350', ['135'])).toBe('ст. 1350');
  // переводы ответа: английский и узбекский в обеих графиках
  expect(markCites('Under Article 150 of the Civil Code (Article 99).', ['150'])).toBe('Under [Article 150](#law-150) of the Civil Code (Article 99).');
  expect(markCites('Kodeksning 150-moddasiga ko‘ra, 13 modda', ['150'])).toBe('Kodeksning [150-moddasiga](#law-150) ko‘ra, 13 modda');
  expect(markCites('МЖТКнинг 324-3-моддаси, 324-модда', ['324-3'])).toBe('МЖТКнинг [324-3-моддаси](#law-324-3), 324-модда');
  expect(markCites('по статье 150 ГК, particle 150', ['150'])).toBe('по [статье 150](#law-150) ГК, particle 150');
  // 324-3 — своя статья, а не 324
  expect(lawNumber('ст. 324-3 КоАО РУз')).toBe('324-3');
  expect(markCites('ст. 324-3 КоАО', ['324'])).toBe('ст. 324-3 КоАО');
  expect(markCites('ст. 324-3 КоАО', ['324-3'])).toBe('[ст. 324-3](#law-324-3) КоАО');
});
