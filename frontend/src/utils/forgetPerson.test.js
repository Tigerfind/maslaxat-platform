import { QueryClient } from 'react-query';
import { forgetPerson } from './forgetPerson';

test('после выхода следующий человек не видит чужих дел и реквизитов', () => {
  const cache = new QueryClient();
  cache.setQueryData(['matters', undefined], [{ title: 'Дело Алиева' }]);
  sessionStorage.setItem('ai-paper:7:1', 'паспорт AA1234567');
  sessionStorage.setItem('bookingDraft', 'развод');
  sessionStorage.setItem('intro', '1');
  forgetPerson(cache);
  expect(cache.getQueryData(['matters', undefined])).toBeUndefined();
  expect(Object.keys(sessionStorage)).toEqual(['intro']);
});
