import { vi } from 'vitest';
import api from '../services/api';
import { leavePhone, startPhone, thisPhone } from './phone';

const tick = () => new Promise((r) => { setTimeout(r, 0); });
const phone = (over = {}) => {
  const on = {};
  const addListener = (event, fn) => { on[event] = fn; return Promise.resolve({ remove: () => { delete on[event]; } }); };
  const PhoneCall = { addListener, take: vi.fn(async () => ({})), setup: vi.fn(async () => ({ push: true, voipToken: 'voip' })), finish: vi.fn(async () => {}), ...over };
  const PushNotifications = { addListener, requestPermissions: vi.fn(async () => ({ receive: 'granted' })), register: vi.fn(async () => on.registration({ value: 'plain' })) };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', Plugins: { PhoneCall, PushNotifications } };
  return { on, PushNotifications };
};
const hooks = () => ({ onAnswer: vi.fn(), onRinging: vi.fn(), onOpen: vi.fn() });
afterEach(() => { leavePhone(); vi.restoreAllMocks(); delete window.Capacitor; });

test('без ключей на сервере или без Firebase в сборке разрешения не спрашиваем', async () => {
  const { PushNotifications } = phone();
  vi.spyOn(api, 'get').mockResolvedValue({ data: { phones: { ios: false } } });
  startPhone('t', hooks()); await tick();
  expect(PushNotifications.requestPermissions).not.toHaveBeenCalled();
  const other = phone({ setup: async () => ({ push: false }) });
  api.get.mockResolvedValue({ data: { phones: { ios: true } } });
  startPhone('t', hooks()); await tick();
  expect(other.PushNotifications.register).not.toHaveBeenCalled();
});

test('телефон записан, ответ до загрузки страницы не потерян, выход его снимает', async () => {
  const { on } = phone({ take: async () => ({ id: 'c1' }) });
  vi.spyOn(api, 'get').mockResolvedValue({ data: { phones: { ios: true } } });
  const post = vi.spyOn(api, 'post').mockResolvedValue({}), del = vi.spyOn(api, 'delete').mockResolvedValue({});
  let knew;
  const h = hooks();
  h.onAnswer.mockImplementation(() => { knew = thisPhone(); });
  const stop = startPhone('вход', h); await tick();
  expect(h.onAnswer).toHaveBeenCalledWith('c1');
  expect(post.mock.calls.map((c) => c[1])).toEqual([{ kind: 'ios_voip', token: 'voip', lang: 'ru' }, { kind: 'ios', token: 'plain', lang: 'ru' }]);
  on.pushNotificationActionPerformed({ notification: { data: { url: '//чужой.сайт' } } });
  on.pushNotificationActionPerformed({ notification: { data: { url: '/cases/1' } } });
  on.pushNotificationActionPerformed({ notification: { data: { type: 'case_document', meta: '{"consultationId":"7"}' } } }); // без адреса — по виду, как колокольчик
  on.pushNotificationActionPerformed({ notification: { data: { type: 'chat_message', meta: 'не json' } } });
  expect(h.onOpen.mock.calls).toEqual([['/cases/1'], ['/consultations/chat/7', undefined]]);
  expect(thisPhone()).toBe('voip');
  expect(knew).toBe('voip'); // свой токен известен до «ответили», иначе сервер позвонит отменой на этот же телефон
  stop(); leavePhone();
  expect(del).toHaveBeenCalledWith('/push/device', { data: { tokens: ['voip', 'plain'] }, headers: { Authorization: 'Bearer вход' } });
});
