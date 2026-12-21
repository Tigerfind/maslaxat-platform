import React, { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate, useLocation } from 'react-router-dom';
import io from 'socket.io-client';
import { createRing } from '../../utils/ring';
import { toast } from 'react-toastify';
import { useTranslation } from '../../i18n';
import { finishPhoneCall, leavePhone, phoneRings, startPhone, thisPhone } from '../../utils/phone';
import IncomingCall from './IncomingCall';

// socket.io живёт на корне хоста, а VITE_API_URL в проде включает /api —
// срезаем его (иначе в проде сокет цепляется к неверному namespace).
const API_URL = (import.meta.env.VITE_API_URL || `${window.location.origin}/api`).replace(/\/api\/?$/, '');
const RING_TIMEOUT_MS = 50000; // звонок снимает сервер через 45 с; это на случай, если связь с ним пропала

/*
  Глобальный приём входящих звонков. Держит собственный socket на уровне App
  (переживает навигацию), слушает 'incoming-call' в персональной комнате
  пользователя и показывает модалку «Вам звонит…» с Принять/Отклонить.
  В приложении iPhone вместо неё звонит сам телефон, см. utils/phone.js.
  Принять → переход на страницу видеозвонка. Не рендерит ничего, пока нет вызова.
*/
const GlobalCallListener = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { isAuthenticated, token } = useSelector((s) => s.auth);
  const socketRef = useRef(null);
  const timeoutRef = useRef(null);
  const ringtoneRef = useRef(null);
  const [call, setCall] = useState(null); // { consultationId, callerId, callerName, callerAvatar, type }
  const [soundBlocked, setSoundBlocked] = useState(false);

  // На самой странице звонка входящие подавляем (мы уже в звонке)
  const onCallPage = location.pathname.startsWith('/consultations/video/');
  const onCallPageRef = useRef(onCallPage);
  useEffect(() => { onCallPageRef.current = onCallPage; }, [onCallPage]);

  // Ответили — на странице или на экране телефона. Звонок к этому мигу могли снять: тогда не ведём в пустую комнату.
  // Сервер не ответил вовсе — идём: связь вернётся уже на странице звонка.
  const answer = async (consultationId) => {
    const { ok } = await socketRef.current.timeout(8000).emitWithAck('call-accept', { consultationId, device: thisPhone() }).catch(() => ({ ok: true }));
    if (ok) navigate(`/consultations/video/${consultationId}`, { state: { answered: true } });
    else if (!onCallPageRef.current) toast.info(t('call.over'));
  };
  const answerRef = useRef(answer);
  answerRef.current = answer;

  useEffect(() => {
    const authToken = token || localStorage.getItem('token');
    if (!isAuthenticated || !authToken) { leavePhone(); return undefined; }

    const socket = io(API_URL, { auth: { token: authToken }, transports: ['websocket', 'polling'] });
    socketRef.current = socket;

    let wait = null;
    const ringing = new Set(); // эти звонки уже на экране iPhone
    socket.on('incoming-call', (data) => {
      if (!data || !data.consultationId) return;
      // Уже на странице звонка — не поднимаем модалку/таймаут (иначе устаревшая
      // модалка всплывёт при уходе со звонка, а таймаут пошлёт лишний decline).
      if (onCallPageRef.current || ringing.has(data.consultationId)) return;
      clearTimeout(wait);
      if (document.hidden && phoneRings() && !thisPhone()) return; // Android свёрнут: звонит экран звонка, вдвоём звонить не надо
      if (thisPhone()) wait = setTimeout(() => setCall(data), 2500); // iPhone сейчас позвонит сам; окно — если его пуш не дошёл
      else setCall(data);
    });
    socket.on('call-cancelled', ({ consultationId }) => {
      clearTimeout(wait);
      setCall((c) => (c && c.consultationId === consultationId ? null : c));
    });
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') setTimeout(() => socket.connect(), 250);
    });

    const stopPhone = startPhone(authToken, {
      onAnswer: async (consultationId) => {
        clearTimeout(wait);
        setCall(null);
        await finishPhoneCall(consultationId); // экран телефона закрыть до включения микрофона, иначе он останется немым
        await answerRef.current(consultationId);
      },
      onRinging: (consultationId) => {
        clearTimeout(wait);
        ringing.add(consultationId);
        setTimeout(() => ringing.delete(consultationId), RING_TIMEOUT_MS);
        setCall(null);
        if (onCallPageRef.current) finishPhoneCall(consultationId);
      },
      onOpen: (path, options) => navigate(path, options),
    });

    return () => {
      clearTimeout(wait);
      stopPhone();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [isAuthenticated, token]); // eslint-disable-line react-hooks/exhaustive-deps

  // Рингтон + вибрация, пока есть входящий вызов
  useEffect(() => {
    if (!call || onCallPage) return undefined;
    if (!ringtoneRef.current) ringtoneRef.current = createRing('incoming');
    ringtoneRef.current.start().then((audible) => setSoundBlocked(!audible));
    return () => ringtoneRef.current && ringtoneRef.current.stop();
  }, [call, onCallPage]);

  // Автосброс вызова по таймауту (не ответили)
  useEffect(() => {
    if (!call) return undefined;
    timeoutRef.current = setTimeout(() => setCall(null), RING_TIMEOUT_MS);
    return () => clearTimeout(timeoutRef.current);
  }, [call]);

  const accept = () => {
    if (!call) return;
    setCall(null);
    answer(call.consultationId);
  };

  const decline = () => {
    if (!call) return;
    socketRef.current?.emit('call-decline', { consultationId: call.consultationId, callerId: call.callerId, device: thisPhone() });
    setCall(null);
  };

  const enableSound = async () => {
    const audible = await ringtoneRef.current?.start();
    setSoundBlocked(!audible);
  };

  if (!call || onCallPage) return null;

  return (
    <IncomingCall call={call} soundBlocked={soundBlocked} onSound={enableSound} onAccept={accept} onDecline={decline} />
  );
};

export default GlobalCallListener;
