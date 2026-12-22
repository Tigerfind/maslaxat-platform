import { expect, it, vi } from 'vitest';
import api from './api';
import clientService from './clientService';
import matterService from './matterService';

// elex думает дольше обычных 10 секунд: короткий срок показывал «не ответил», хотя ответ был в пути
it('вопрос у доски ждёт ответа ИИ минутами, а не 10 секунд', async () => {
  const post = vi.spyOn(api, 'post').mockResolvedValue({ data: {} });
  const cases = Object.values(clientService).find((s) => s?.askCaseBoard) || clientService;
  await cases.askCaseBoard('1', 'Кто?', []);
  await matterService.askBoard('1', 'Кто?', []);
  await matterService.askOwnBoard('1', 'Кто?', []);
  expect(post.mock.calls.map((c) => c[2]?.timeout >= 120000)).toEqual([true, true, true]);
});
