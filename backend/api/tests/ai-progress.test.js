const aiProgress = require('../src/services/aiProgress');

test('ход ИИ: этап, число и первые статьи копятся, часть письма помнится до смены этапа', () => {
  const on = aiProgress.tracker('t1');
  on('read');
  expect(aiProgress.get('t1')).toEqual({ stage: 'read', found: null, refs: [], part: null });
  on('search', { found: 6, sources: ['a', 'b', 'c', 'd', 'e'].map((r) => ({ ref: `ст. ${r}` })) });
  on('write', { part: 'chain' });
  on('write');
  expect(aiProgress.get('t1')).toEqual({ stage: 'write', found: 6, refs: ['ст. a', 'ст. b', 'ст. c', 'ст. d'], part: 'chain' });
  on('check');
  expect(aiProgress.get('t1').part).toBeNull();
  aiProgress.clear('t1');
  expect(aiProgress.get('t1')).toBeNull();
});
