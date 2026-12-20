// Кто кому сейчас звонит. Ведёт сервер: у собеседника может быть несколько устройств, а вкладка звонящего — закрыться.
// shortcut: память одного процесса; при нескольких экземплярах сервера перенести в Redis
const RING_MS = 45000;

function createCallRings(onSilent, ms = RING_MS) {
  const rings = new Map(); // consultationId → { callerId, calleeId, callerName, socketId, key, timer }
  /** Снять вызов, если userId в нём участвует. Вернёт его один раз: второе устройство уже ничего не получит. */
  const take = (consultationId, userId, side) => {
    const ring = rings.get(consultationId);
    if (!ring || ring[side] !== userId) return null;
    clearTimeout(ring.timer);
    rings.delete(consultationId);
    return ring;
  };
  return {
    start(consultationId, ring) {
      clearTimeout(rings.get(consultationId)?.timer);
      const timer = setTimeout(() => { rings.delete(consultationId); onSilent(consultationId, ring); }, ms);
      timer.unref?.();
      rings.set(consultationId, { ...ring, timer });
    },
    /** Связь звонящего мигнула, а телефон ещё звонит: тот же вызов, второй раз не звоним */
    rejoin(consultationId, callerId, socketId) {
      const ring = rings.get(consultationId);
      if (ring?.callerId !== callerId) return false;
      ring.socketId = socketId;
      return true;
    },
    /** Снять все вызовы молча: сервер или тест закрывается */
    stop() { for (const ring of rings.values()) clearTimeout(ring.timer); rings.clear(); },
    live: (consultationId) => rings.has(consultationId),
    cancelled: (consultationId, userId) => take(consultationId, userId, 'callerId'),
    answered: (consultationId, userId) => take(consultationId, userId, 'calleeId'),
    /** Отклонили прямо на экране телефона, не открывая приложения: вместо входа — ключ из пуша */
    declined(consultationId, key) {
      const ring = rings.get(consultationId);
      return key && ring?.key === key ? take(consultationId, ring.calleeId, 'calleeId') : null;
    },
    /** Кто сейчас звонит этому человеку: приложение открыли уже во время звонка */
    waiting: (userId) => [...rings.values()].find((ring) => ring.calleeId === userId),
    /** Звонящий пропал вместе с соединением */
    dropped(socketId) {
      for (const [consultationId, ring] of rings) if (ring.socketId === socketId) return { consultationId, ring: take(consultationId, ring.callerId, 'callerId') };
      return null;
    },
  };
}

module.exports = { createCallRings };
