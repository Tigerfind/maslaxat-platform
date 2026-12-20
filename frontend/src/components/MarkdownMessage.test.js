import { lawNumber, markCites } from './MarkdownMessage';

test('only articles whose text we hold become citation links', () => {
  expect(lawNumber('ст. 13 «О защите прав потребителей»')).toBe('13');
  expect(markCites('По ст. 13 Закона и ст. 150 ГК, срок 10 дней (ст. 18 ЗоЗПП), часть 135.', ['13', '150']))
    .toBe('По [ст. 13](#law-13) Закона и [ст. 150](#law-150) ГК, срок 10 дней (ст. 18 ЗоЗПП), часть 135.');
  expect(markCites('ст. 1350', ['135'])).toBe('ст. 1350');
  // 324-3 — своя статья, а не 324
  expect(lawNumber('ст. 324-3 КоАО РУз')).toBe('324-3');
  expect(markCites('ст. 324-3 КоАО', ['324'])).toBe('ст. 324-3 КоАО');
  expect(markCites('ст. 324-3 КоАО', ['324-3'])).toBe('[ст. 324-3](#law-324-3) КоАО');
});
