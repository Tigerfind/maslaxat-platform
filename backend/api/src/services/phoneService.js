const logger = require('../config/logger');
const { DeviceToken } = require('../models');
const senders = require('./phoneSenders');

// Телефоны человека. Звонок уходит отдельным видом пуша: телефон сам рисует экран входящего, даже если приложение закрыто.

// Пуши одному телефону идут по порядку: отмена, обогнавшая звонок, оставила бы его звонить
const line = new Map(); // token → последняя отправка
const inTurn = (token, send) => {
  const turn = (line.get(token) || Promise.resolve()).then(send);
  line.set(token, turn);
  return turn.finally(() => { if (line.get(token) === turn) line.delete(token); });
};

async function each(userId, kinds, message, skip) {
  const ready = kinds.filter((kind) => senders[kind === 'android' ? 'google' : 'apple'].ready());
  if (!ready.length) return 0;
  const devices = (await DeviceToken.findAll({ where: { userId, kind: ready } })).filter((d) => d.token !== skip);
  const sent = await Promise.all(devices.map(async (device) => {
    const result = await inTurn(device.token, () => senders[device.kind === 'android' ? 'google' : 'apple'].send(device.token, message(device.kind)).catch((err) => { logger.error('[Phone] push', { error: err.message }); return false; }));
    if (result === 'gone') await device.destroy().catch(() => {});
    return result === true;
  }));
  return sent.filter(Boolean).length;
}

// Всё строками: Google отвергает пуш, если в data есть null. Темы дела здесь нет: экран звонка виден и на заблокированном телефоне
const call = (kind, consultationId, { callerName, callerRole, callerAvatar, startsAt, type, key } = {}) => (device) => {
  const data = {
    kind, call_id: consultationId, caller_name: callerName || '', key: key || '', caller_role: callerRole || '',
    starts_at: startsAt || '', call_type: type || '', caller_avatar: /^https?:/.test(callerAvatar || '') ? callerAvatar : '',
  };
  return device === 'android' ? { data } : { voip: true, body: data };
};

module.exports = {
  /** Позвонить на телефоны (who — payload входящего и key). Вернёт, на сколько дошло. */
  ring: (userId, who) => each(userId, ['ios_voip', 'android'], call('call', who.consultationId, who)),
  /** Отклонили на экране телефона; что делать, знает signaling.js */
  onDecline: () => {},
  /** На какие телефоны сервер умеет звонить: без ключей приложение и не спрашивает разрешения */
  ready: () => ({ ios: senders.apple.ready(), android: senders.google.ready() }),
  /** Снять звонок: ответили с другого устройства или звонящий передумал. skip — телефон, с которого ответили. */
  hush: (userId, consultationId, skip) => each(userId, ['ios_voip', 'android'], call('call_cancel', consultationId), skip).catch(() => 0),
  /** Обычное уведомление */
  notify: (userId, { title, body, metadata }) => {
    const url = String(metadata?.url || '');
    return each(userId, ['ios', 'android'], (kind) => (kind === 'android'
      ? { data: { url }, notification: { title, body } }
      : { body: { aps: { alert: { title, body }, sound: 'default' }, url } }));
  },
};
