import api from './api';

const answer401 = (config) => Promise.reject(Object.assign(new Error('401'), { config, response: { status: 401, data: {} } }));
beforeEach(() => { localStorage.clear(); window.history.replaceState({}, '', '/login'); }); // со страницы входа перехода нет

test('опоздавший отказ на прежний токен новый вход не стирает', async () => {
  localStorage.setItem('token', 'old');
  api.defaults.adapter = (config) => { localStorage.setItem('token', 'new'); return answer401(config); };
  await expect(api.get('/cases')).rejects.toThrow();
  expect(localStorage.getItem('token')).toBe('new');
});

test('отказ на текущий токен заканчивает вход', async () => {
  localStorage.setItem('token', 'now');
  localStorage.setItem('user', '{}');
  api.defaults.adapter = answer401;
  await expect(api.get('/cases')).rejects.toThrow();
  expect(localStorage.getItem('token')).toBeNull();
  expect(localStorage.getItem('user')).toBeNull();
});
