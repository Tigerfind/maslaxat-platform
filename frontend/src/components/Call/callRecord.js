import { useCallback, useEffect, useRef, useState } from 'react';
import api from '../../services/api';

const url = (id, path = '') => `/consultations/${id}/transcript${path}`;
/** Расшифровка звонков убрана из интерфейса 22.12.2026; сервер и сохранённые записи не тронуты. true — вернуть всё сразу. */
export const CALL_RECORD_SHOWN = false;

export const transcriptApi = {
  get: async (id) => (await api.get(url(id))).data,
  act: async (id, action, body) => (await api.post(url(id, `/${action}`), body)).data,
  remove: async (id) => (await api.delete(url(id))).data,
};

/** Пишет один микрофон и шлёт его кусками по порядку; обрыв связи пережидает. Возвращает «стоп». */
export const recordTrack = (consultationId, track, send = (query, data) => api.put(url(consultationId, `/audio${query}`), data, { headers: { 'Content-Type': 'application/octet-stream' } }), wait = 1500) => {
  const mimeType = ['audio/webm;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
  const recorder = new MediaRecorder(new MediaStream([track]), { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
  let take = ''; let seq = 0; let dead = false; let queue = Promise.resolve();
  const push = async (n, data) => {
    for (let tries = 0; !dead; tries += 1) {
      try {
        const res = await send(`?seq=${n}${take ? `&take=${take}` : ''}`, data);
        take = res.data.take;
        return;
      } catch (err) {
        // Отказ сервера повтором не исправить; без пропавшего куска остальное не прочитать
        if (err.response || tries >= 8) dead = true;
        else await new Promise((r) => setTimeout(r, wait * (tries + 1)));
      }
    }
  };
  recorder.ondataavailable = ({ data }) => { if (data.size) { const n = seq; seq += 1; queue = queue.then(() => push(n, data)); } };
  recorder.start(5000);
  return () => { if (recorder.state !== 'inactive') recorder.stop(); };
};

/** Состояние записи в звонке. Пишем, пока согласие действует и собеседник на связи. */
export const useCallRecord = ({ consultationId, streamRef, live }) => {
  const [state, setState] = useState({ status: null, available: false });
  const apply = useCallback((next) => setState((was) => ({ ...was, ...next })), []);
  const stopRef = useRef(null);

  useEffect(() => { if (live) transcriptApi.get(consultationId).then(apply).catch(() => {}); }, [apply, consultationId, live]); // после обрыва связи событие могло пройти мимо
  useEffect(() => {
    const track = streamRef.current?.getAudioTracks()[0];
    if (state.status !== 'recording' || !live || !track || !window.MediaRecorder) return undefined;
    stopRef.current = recordTrack(consultationId, track);
    return () => stopRef.current();
  }, [consultationId, live, state.status, streamRef]);

  const act = useCallback(async (action, body) => apply(await transcriptApi.act(consultationId, action, body)), [apply, consultationId]);
  return { ...state, apply, act };
};
