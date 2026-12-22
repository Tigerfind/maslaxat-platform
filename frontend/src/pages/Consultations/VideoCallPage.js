import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useLocation, useParams, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  Badge,
  Dialog,
  useMediaQuery,
  Menu,
  MenuItem,
} from '@mui/material';
import { MicOutlined, MicOffOutlined, VideocamOutlined, VideocamOffOutlined, ScreenShareOutlined, StopScreenShareOutlined, ChatBubbleOutline, SendOutlined, CloseOutlined, CallOutlined, MoreVertOutlined } from '../../components/UI/iconSet';
import { io } from 'socket.io-client';
import Peer from 'simple-peer';
import CallSign from '../../components/Call/CallSign';
import { resolvePublicAssetUrl } from '../../services/clientService';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import { CALL_RECORD_SHOWN, useCallRecord } from '../../components/Call/callRecord';
import { meetLogo } from '../../components/Brand/Logo';
import { createClientMessageId, mergeChatMessages, normalizeMessagePage, sendChatMessage } from '../../utils/chatMessages';
import { callElapsedSeconds, mediaConstraintsForCall, remoteCallEndAction, safeEndError, videoAccessState } from './videoCallLifecycle';
import { consultationDialogPaperSx, localeForLanguage } from '../../utils/consultationLocale';
import { nearDate } from '../../utils/nearDate';
import CallOver from './CallOver';
import { createRing } from '../../utils/ring';
import './meet.css';
import { safeRequestError } from '../../utils/consultationPresentation';
import { classifyMediaError, playMediaElement, reconcileMediaSelection } from '../../utils/mediaSession';

// Короткий сигнал (Web Audio, без файлов) — уведомление о времени
function beep() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 660;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.52);
    setTimeout(() => ctx.close().catch(() => {}), 700);
  } catch (e) { /* автоплей заблокирован */ }
}

// Derive Socket.IO server URL: strip /api suffix from API URL if present
const API_URL = (import.meta.env.VITE_API_URL || `${window.location.origin}/api`).replace(/\/api\/?$/, '');

const VideoCallPage = () => {
  const { consultationId } = useParams();
  const navigate = useNavigate();
  const { state: arrived } = useLocation();
  const { user, token: authToken } = useSelector((state) => state.auth);
  const { t, language } = useTranslation();
  const locale = localeForLanguage(language);
  const wideScreen = useMediaQuery('(min-width:861px)');

  // State
  const [consultation, setConsultation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [connected, setConnected] = useState(false);
  const [peerConnected, setPeerConnected] = useState(false);
  const [remoteName, setRemoteName] = useState('');
  const [remoteMedia, setRemoteMedia] = useState({ audio: true, video: true }); // состояние камеры/микрофона собеседника
  const [endSummary, setEndSummary] = useState(null); // { seconds } — сводка после завершения
  const [endPending, setEndPending] = useState(false);
  const [endError, setEndError] = useState(null);
  const [completionRequested, setCompletionRequested] = useState(false);
  const [remoteLeft, setRemoteLeft] = useState(false); // собеседник вышел из звонка (не краткий обрыв)
  const wasConnectedRef = useRef(false); // был ли реальный сеанс (для «переподключение» и сводки)

  // Экран подготовки перед входом (лобби)
  const [inLobby, setInLobby] = useState(true);
  const [devices, setDevices] = useState({ cameras: [], mics: [], speakers: [] });
  const [selectedCam, setSelectedCam] = useState('');
  const [selectedMic, setSelectedMic] = useState('');
  // устройства, которые дал браузер «по умолчанию»: только показываем в списке — запись в selected* заново включала камеру, и «Войти в звонок» терялось
  const [liveIds, setLiveIds] = useState({ cam: '', mic: '' });
  const [selectedSpeaker, setSelectedSpeaker] = useState(''); // устройство вывода звука (setSinkId)
  const [lobbyCamOn, setLobbyCamOn] = useState(true);
  const [lobbyMicOn, setLobbyMicOn] = useState(true);
  const [micLevel, setMicLevel] = useState(0);
  const [permError, setPermError] = useState(null);
  const [audioFallback, setAudioFallback] = useState(false);
  const [mediaRetry, setMediaRetry] = useState(0);
  const [meterState, setMeterState] = useState('idle');
  const [mediaStatus, setMediaStatus] = useState('prompt');
  const lobbyVideoRef = useRef(null);
  const lobbyStreamRef = useRef(null);
  const lobbyAudioCtxRef = useRef(null);
  const meterRequestedRef = useRef(false);
  // выбранные устройства/состояние переносим в звонок
  const joinPrefsRef = useRef({ camId: '', micId: '', cam: true, mic: true });

  // Media controls
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [, setIsFullscreen] = useState(false);
  const [moreAnchor, setMoreAnchor] = useState(null);
  const [playbackBlocked, setPlaybackBlocked] = useState(false);

  // Call state
  const [callDuration, setCallDuration] = useState(0);
  const [callStartTime, setCallStartTime] = useState(null);
  // Биллинг (модель B): когда ОБА в звонке — сервер шлёт billing:call-started с моментом
  // старта и окном до захвата (5 мин). Ранний выход → billing:call-paused (сброс).
  const [billing, setBilling] = useState(null); // { startedAt(ms), captureAfterMs } | null
  const [ringStatus, setRingStatus] = useState(null); // null|'ringing'|'offline'|'declined'|'silent'
  const ringStatusRef = useRef(null);
  useEffect(() => { ringStatusRef.current = ringStatus; }, [ringStatus]);
  const lastCallRef = useRef(0); // когда звонили в последний раз; 0 — ещё не звонили
  const [shaky, setShaky] = useState(false); // соединение было, сейчас прервалось и восстанавливается: держим последний кадр
  // Пока вызываем — гудки, как в телефоне
  useEffect(() => {
    if (ringStatus !== 'ringing') return undefined;
    const tone = createRing('outgoing');
    tone.start();
    return tone.stop;
  }, [ringStatus]);
  const [quality, setQuality] = useState(null); // null|'good'|'ok'|'poor' — качество связи
  const [extendOpen, setExtendOpen] = useState(false);
  const [extending, setExtending] = useState(false);
  const [extendWaiting, setExtendWaiting] = useState(false); // ждём ответ собеседника
  const [incomingExtend, setIncomingExtend] = useState(null); // { minutes, from }
  const EXTEND_MIN = 30; // сервер принимает только 30 (EXTEND_MINUTES в routes/video.js)
  const extendWaitRef = useRef(null);
  const extendWaitingRef = useRef(false);
  const endedRef = useRef(false);

  // In-call chat
  const [shortcutsOpen, setShortcutsOpen] = useState(false); // оверлей-шпаргалка горячих клавиш
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  const chatOpenRef = useRef(false);
  const chatEndRef = useRef(null);
  const pendingChatRef = useRef(null);

  // Refs
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteStreamRef = useRef(null); // держим удалённый поток, т.к. <video> монтируется только при peerConnected
  const socketRef = useRef(null);
  const peerRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const containerRef = useRef(null);
  const timerRef = useRef(null);
  const pendingSignalsRef = useRef([]);
  const callStartedRef = useRef(false);
  const calleeIdRef = useRef(null); // id другой стороны — чтобы отменить ring при отбое
  const peerConnectedRef = useRef(false);
  const seatRef = useRef(createClientMessageId()); // эта страница: после обрыва сервер вернёт ей её место
  const pairRef = useRef(null); // номер соединения: сигналы прежнего в новое не пускаем
  const acknowledgedPeersRef = useRef(new Set());
  const iceServersRef = useRef([
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ]);
  const callDurationRef = useRef(0);
  const warnedRef = useRef({ five: false, one: false, up: false });
  const lastAccessRefreshRef = useRef(0);
  const accessRolloverRef = useRef(new Set());

  const record = useCallRecord({ consultationId, streamRef: localStreamRef, live: peerConnected });
  const { apply: applyRecord, act: recordAct } = record;

  // quiet — обновить, не трогая экран: крутилка или ошибка посреди разговора убрали бы видео
  const loadConsultation = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) { setLoading(true); setError(null); }
    try {
      const response = await api.get(`/video/consultation/${consultationId}`);
      const cons = response.data;
      if (Array.isArray(cons.iceServers) && cons.iceServers.length) iceServersRef.current = cons.iceServers;
      setConsultation(cons);
      if (cons.callStartedAt) setCallStartTime(new Date(cons.callStartedAt).getTime());
      if (cons && user?.id) calleeIdRef.current = cons.clientId === user.id ? cons.lawyerId : cons.clientId;
    } catch (err) {
      if (!quiet) setError('videoCall.loadError');
      console.error('Load consultation error:', err);
    } finally { if (!quiet) setLoading(false); }
  }, [consultationId, user?.id]);

  // Load consultation details
  useEffect(() => {
    loadConsultation();
  }, [loadConsultation]);

  useEffect(() => {
    const refresh = () => {
      const now = Date.now();
      if (now - lastAccessRefreshRef.current < 500) return;
      lastAccessRefreshRef.current = now;
      loadConsultation({ quiet: Boolean(consultation) });
    };
    const visible = () => { if (document.visibilityState === 'visible') refresh(); };
    const retryAt = consultation?.access?.retryAt || consultation?.access?.joinAvailableAt;
    const retryMs = new Date(retryAt).getTime();
    const rolloverKey = consultation && retryAt ? `${consultation.id}:${retryAt}` : null;
    const timer = consultation && consultation.access?.canJoin !== true && Number.isFinite(retryMs) && !accessRolloverRef.current.has(rolloverKey)
      ? setTimeout(() => { accessRolloverRef.current.add(rolloverKey); refresh(); }, Math.max(0, retryMs - Date.now()) + 100) : null;
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', visible);
    return () => { if (timer) clearTimeout(timer); window.removeEventListener('online', refresh); document.removeEventListener('visibilitychange', visible); };
  }, [consultation, loadConsultation]);

  useEffect(() => {
    if (!consultation?.iceServersExpiresAt) return undefined;
    const refreshIn = Math.max(
      60000,
      new Date(consultation.iceServersExpiresAt).getTime() - Date.now() - 5 * 60 * 1000,
    );
    const timer = setTimeout(async () => {
      try {
        const { data } = await api.get(`/video/consultation/${consultationId}`);
        if (Array.isArray(data.iceServers) && data.iceServers.length) {
          iceServersRef.current = data.iceServers;
          const connection = peerRef.current?._pc;
          if (connection?.setConfiguration) {
            connection.setConfiguration({ ...connection.getConfiguration(), iceServers: data.iceServers });
            connection.restartIce?.();
          }
        }
        setConsultation((current) => current && ({ ...current, iceServersExpiresAt: data.iceServersExpiresAt || null }));
      } catch (refreshError) {
        console.error('TURN credentials refresh failed:', refreshError);
      }
    }, refreshIn);
    return () => clearTimeout(timer);
  }, [consultation?.iceServersExpiresAt, consultationId]);

  // Держим ref в синхроне со state (для доступа из endCall-замыкания)
  useEffect(() => { peerConnectedRef.current = peerConnected; if (peerConnected) meetLogo(); }, [peerConnected]);
  useEffect(() => { callDurationRef.current = callDuration; }, [callDuration]);

  useEffect(() => { extendWaitingRef.current = extendWaiting; }, [extendWaiting]);

  // Синхронизируем состояние фуллскрина с реальным (в т.ч. выход по ESC),
  // иначе кнопка «залипала» в неверном состоянии.
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!(document.fullscreenElement || document.webkitFullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Предупреждения о времени: за 5 мин, за 1 мин (+сигнал) и при истечении.
  useEffect(() => {
    if (!peerConnected || !consultation) return;
    const rem = (consultation.duration || 60) * 60 - callDuration;
    const w = warnedRef.current;
    if (rem <= 300 && rem > 60 && !w.five) { w.five = true; toast.info(t('videoCall.warn5')); }
    if (rem <= 60 && rem > 0 && !w.one) { w.one = true; toast.warning(t('videoCall.warn1')); beep(); }
    if (rem <= 0 && !w.up) { w.up = true; toast.warning(t('videoCall.timeUp')); beep(); }
  }, [callDuration, peerConnected, consultation, t]);

  // Индикатор качества связи: опрашиваем WebRTC-статистику (RTT + потери пакетов)
  useEffect(() => {
    if (!peerConnected) { setQuality(null); return undefined; }
    const iv = setInterval(async () => {
      const pc = peerRef.current && peerRef.current._pc;
      if (!pc || !pc.getStats) return;
      try {
        const stats = await pc.getStats();
        let rtt = null; let lost = 0; let recv = 0;
        stats.forEach((r) => {
          if (r.type === 'candidate-pair' && r.currentRoundTripTime != null && (r.nominated || r.state === 'succeeded')) {
            rtt = r.currentRoundTripTime;
          }
          if (r.type === 'inbound-rtp' && (r.kind === 'video' || r.mediaType === 'video')) {
            lost = r.packetsLost || 0; recv = r.packetsReceived || 0;
          }
        });
        const loss = recv + lost > 0 ? lost / (recv + lost) : 0;
        let q = 'good';
        if ((rtt != null && rtt > 0.3) || loss > 0.05) q = 'ok';
        if ((rtt != null && rtt > 0.6) || loss > 0.12) q = 'poor';
        setQuality(q);
      } catch (e) { /* stats недоступны — игнор */ }
    }, 3000);
    return () => clearInterval(iv);
  }, [peerConnected]);

  // Чат: синхрон ref, сброс непрочитанных при открытии, автоскролл
  useEffect(() => {
    chatOpenRef.current = chatOpen;
    if (chatOpen) setChatUnread(0);
  }, [chatOpen]);
  useEffect(() => {
    if (chatOpen) chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [chatMessages, chatOpen]);

  // История чата этой консультации (чтобы в звонке была видна прежняя переписка)
  useEffect(() => {
    let alive = true;
    api.get(`/chat/${consultationId}/messages`)
      .then((res) => {
        if (!alive) return;
        // Мержим историю с уже пришедшими realtime-сообщениями (дедуп по id),
        // а не затираем — иначе сообщение, пришедшее до резолва истории, терялось.
        const hist = normalizeMessagePage(res.data).messages;
        setChatMessages((prev) => {
          return mergeChatMessages(hist, prev);
        });
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [consultationId]);

  useEffect(() => {
    if (callStartTime) {
      timerRef.current = setInterval(() => {
        setCallDuration(callElapsedSeconds(callStartTime));
      }, 1000);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [callStartTime]);

  // Format call duration
  const formatDuration = (seconds) => {
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  // Create WebRTC peer connection
  const createPeer = useCallback((targetSocketId, stream, initiator, pair) => {
    // Забираем накопленные ранние сигналы (пришли до создания peer) в локальную
    // переменную ДО очистки буфера — чтобы прогнать их после создания peer.
    // Раньше буфер очищался здесь, а flush ниже видел уже пустой массив → ранние
    // WebRTC-сигналы (offer/answer) молча терялись.
    const buffered = pendingSignalsRef.current.filter((early) => early.pair === pair);
    pendingSignalsRef.current = [];
    pairRef.current = pair;

    const previous = peerRef.current;
    peerRef.current = null; // прежнее закрывается молча, экран остаётся на последнем кадре
    previous?.destroy();
    if (wasConnectedRef.current) setShaky(true);
    const screen = screenStreamRef.current?.getVideoTracks()[0];

    const peer = new Peer({
      initiator,
      trickle: true,
      stream: screen ? new MediaStream([...stream.getAudioTracks(), screen]) : stream, // показ экрана переживает переподключение
      config: {
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 10,
      },
    });

    const acknowledgePeer = () => {
      if (acknowledgedPeersRef.current.has(targetSocketId)) return;
      acknowledgedPeersRef.current.add(targetSocketId);
      socketRef.current?.emit('peer-connected', { consultationId, peerSocketId: targetSocketId }, (result) => {
        if (!result?.ok) {
          acknowledgedPeersRef.current.delete(targetSocketId);
          return;
        }
        if (result.startedAt) setCallStartTime(new Date(result.startedAt).getTime());
        if (result.bilateral) api.post(`/video/consultation/${consultationId}/start`).catch(() => {});
      });
    };

    peer.on('signal', (signal) => {
      socketRef.current?.emit('signal', { to: targetSocketId, signal, pair });
    });

    peer.on('stream', (remoteStream) => {
      // Сохраняем поток в реф: сам <video ref={remoteVideoRef}> ещё НЕ смонтирован
      // (он рендерится только при peerConnected). Прямое присваивание тут делает
      // no-op, если элемента нет — реальное подключение делает эффект по peerConnected.
      remoteStreamRef.current = remoteStream;
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        playMediaElement(remoteVideoRef.current).then((played) => setPlaybackBlocked(!played));
      }
      // Синхронизируем своё состояние камеры/микрофона с собеседником при соединении
      const s = localStreamRef.current;
      socketRef.current?.emit('media-state', {
        audio: s?.getAudioTracks()[0]?.enabled ?? true,
        video: consultation.callMode === 'audio' ? false : (s?.getVideoTracks()[0]?.enabled ?? true),
      });
    });

    // Только здесь связь доказана. Поток ('stream') приходит раньше, ещё до соединения: по нему нельзя ни показать разговор, ни начать счёт
    peer.on('connect', () => {
      if (peerRef.current !== peer) return;
      setShaky(false);
      setPeerConnected(true);
      wasConnectedRef.current = true;
      acknowledgePeer();
    });

    peer.on('iceStateChange', (ice) => {
      if (peerRef.current !== peer || !peer.connected) return;
      setShaky(ice === 'disconnected');
    });

    peer.on('close', () => {
      if (peerRef.current === peer) setShaky(true); // соединит заново сторож ниже
    });

    peer.on('error', (err) => {
      console.error('Peer error:', err);
    });

    peerRef.current = peer;

    // Прогоняем ранние сигналы, пришедшие до создания peer
    buffered.forEach(({ signal }) => {
      try {
        peer.signal(signal);
      } catch (e) {
        console.error('Error applying pending signal:', e);
      }
    });
  }, [consultationId, consultation?.callMode]);

  const stopCallTransport = useCallback((emitEvent = true) => {
    if (endedRef.current) return;
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    localStreamRef.current = null;
    screenStreamRef.current?.getTracks().forEach((track) => track.stop());
    screenStreamRef.current = null;
    peerRef.current?.destroy();
    peerRef.current = null;
    if (emitEvent) {
      socketRef.current?.emit('end-call');
      if (!peerConnectedRef.current && calleeIdRef.current) socketRef.current?.emit('call-cancel', { consultationId, calleeId: calleeIdRef.current });
    }
    socketRef.current?.disconnect();
    socketRef.current = null;
    endedRef.current = true;
  }, [consultationId]);

  // Позвонить собеседнику. Сервер не принимает вызов чаще раза в 3 секунды — ждём сами, чтобы нажатие не пропало
  const callOther = useCallback(() => {
    setRingStatus('ringing');
    const wait = lastCallRef.current ? Math.max(0, lastCallRef.current + 3100 - Date.now()) : 0;
    lastCallRef.current = Date.now() + wait;
    setTimeout(() => socketRef.current?.emit('call-user', { consultationId }), wait);
  }, [consultationId]);

  // Заменить камеру или микрофон на ходу, не разрывая разговор
  const swapTrack = useCallback(async (kind, wanted) => {
    const stream = localStreamRef.current;
    const old = stream?.getTracks().find((track) => track.kind === kind);
    if (!old) return;
    old.onended = null;
    old.stop(); // телефон не отдаст вторую камеру, пока занята первая
    try {
      const take = (constraint) => navigator.mediaDevices.getUserMedia({ [kind]: constraint });
      const [fresh] = (await take(wanted).catch(() => take(true))).getTracks();
      if (localStreamRef.current !== stream) { fresh.stop(); return; }
      fresh.enabled = old.enabled;
      fresh.onended = () => swapTrack(kind, true);
      stream.removeTrack(old);
      stream.addTrack(fresh);
      if (kind === 'video' && screenStreamRef.current) return; // идёт показ экрана: камера вернётся после него
      await peerRef.current?._pc?.getSenders().find((sender) => sender.track?.kind === kind)?.replaceTrack(fresh);
    } catch (mediaFailure) {
      if (localStreamRef.current !== stream) return;
      const { reason } = classifyMediaError(mediaFailure);
      toast.error(t(`videoCall.media_${kind === 'audio' ? 'microphone' : 'camera'}_${reason}`));
      old.enabled = false;
      (kind === 'audio' ? setAudioEnabled : setVideoEnabled)(false);
      socketRef.current?.emit('media-state', {
        audio: stream.getAudioTracks()[0]?.enabled ?? false, video: stream.getVideoTracks()[0]?.enabled ?? false,
      });
    }
  }, [t]);

  const switchCamera = async () => {
    const cameras = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput');
    const now = localStreamRef.current?.getVideoTracks()[0]?.getSettings().deviceId;
    const next = cameras[(cameras.findIndex((d) => d.deviceId === now) + 1) % cameras.length];
    if (next && next.deviceId !== now) await swapTrack('video', { deviceId: { exact: next.deviceId } });
  };

  // End call. Only an explicit client action settles the consultation.
  const handleEndCall = useCallback(async (emitEvent = true) => {
    if (endPending) return;
    setEndPending(true);
    setEndError(null);
    stopCallTransport(emitEvent);

    if (!wasConnectedRef.current) {
      setEndPending(false);
      navigate(user?.role === 'lawyer' ? '/lawyer/dashboard' : '/consultations');
      return;
    }

    if (record.status === 'recording') recordAct('stop').catch(() => {}); // не дошло — сервер закончит сам, когда звук перестанет приходить

    // Mark consultation as completed + фактическая длительность звонка
    const seconds = callDurationRef.current;
    try {
      const { data } = await api.post(`/video/consultation/${consultationId}/end`);
      setCompletionRequested(false);
      setEndSummary({ seconds: Number.isFinite(data.actualDuration) ? data.actualDuration : seconds, awaitingClientConfirmation: data.awaitingClientConfirmation === true });
    } catch (err) {
      setEndError(safeEndError(err));
    } finally {
      setEndPending(false);
    }
  }, [consultationId, endPending, navigate, record.status, recordAct, stopCallTransport, user?.role]);

  const recordDo = (action, body) => recordAct(action, body)
    .then(() => { if (action === 'ask') toast.info(t('record.asked')); })
    .catch((err) => toast.error(err.response?.data?.error || t('common.error')));

  const requestEndCall = () => {
    if (user?.role === 'client' && wasConnectedRef.current) setCompletionRequested(true);
    else handleEndCall(true);
  };

  // ─── Лобби: превью камеры, список устройств, уровень микрофона ───
  const consultationLoaded = Boolean(consultation);
  const accessState = videoAccessState(consultation);
  const extensionAvailable = consultation?.capabilities?.extensionPayments === true;
  const nativeAudioOnly = consultation?.callMode === 'audio';
  const audioOnly = nativeAudioOnly || audioFallback;
  useEffect(() => {
    if (!inLobby || !consultationLoaded || !accessState.allowed) return undefined;
    let cancelled = false;
    let raf;
    const start = async () => {
      setMediaStatus('checking');
      try {
        const stream = await navigator.mediaDevices.getUserMedia(mediaConstraintsForCall(
          consultation.callMode,
          { camId: selectedCam, micId: selectedMic, audioOnly },
        ));
        if (cancelled) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        lobbyStreamRef.current = stream;
        setPermError(null);
        setMediaStatus('granted');
        if (lobbyVideoRef.current) lobbyVideoRef.current.srcObject = stream;
        stream.getVideoTracks().forEach((tr) => { tr.enabled = lobbyCamOn; });
        stream.getAudioTracks().forEach((tr) => { tr.enabled = lobbyMicOn; });
        stream.getTracks().forEach((track) => {
          track.onended = () => {
            if (cancelled) return;
            const device = track.kind === 'audio' ? 'microphone' : 'camera';
            setPermError({ reason: 'revoked', device, canUseAudioOnly: device === 'camera' && !audioOnly });
            setMediaStatus('revoked');
          };
        });

        const list = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled) {
          const nextDevices = {
            cameras: list.filter((d) => d.kind === 'videoinput'),
            mics: list.filter((d) => d.kind === 'audioinput'),
            speakers: list.filter((d) => d.kind === 'audiooutput'),
          };
          setDevices(nextDevices);
          const nextSelection = reconcileMediaSelection(
            { camera: selectedCam, microphone: selectedMic, speaker: selectedSpeaker },
            { cameras: nextDevices.cameras, microphones: nextDevices.mics, speakers: nextDevices.speakers },
          );
          if (selectedCam && !nextSelection.camera) setSelectedCam('');
          if (selectedMic && !nextSelection.microphone) setSelectedMic('');
          if (selectedSpeaker && !nextSelection.speaker) setSelectedSpeaker('');
          setLiveIds({ cam: stream.getVideoTracks()[0]?.getSettings().deviceId || '', mic: stream.getAudioTracks()[0]?.getSettings().deviceId || '' });
        }

        const AC = window.AudioContext || window.webkitAudioContext;
        if (meterRequestedRef.current && AC) {
          const ctx = new AC();
          lobbyAudioCtxRef.current = ctx;
          if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
          if (ctx.state === 'suspended') setMeterState('suspended');
          else setMeterState('active');
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          ctx.createMediaStreamSource(stream).connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            if (cancelled) return;
            analyser.getByteFrequencyData(data);
            const avg = data.reduce((a, b) => a + b, 0) / data.length;
            setMicLevel(Math.min(100, Math.round(avg * 1.6)));
            raf = requestAnimationFrame(tick);
          };
          tick();
        } else if (meterRequestedRef.current) setMeterState('unsupported');
      } catch (e) {
        if (!cancelled) {
          const failure = classifyMediaError(e, { audioOnly });
          setPermError(failure);
          setMediaStatus(failure.reason);
        }
      }
    };
    start();
    return () => {
      cancelled = true;
      if (raf) cancelAnimationFrame(raf);
      if (lobbyStreamRef.current) { lobbyStreamRef.current.getTracks().forEach((tr) => tr.stop()); lobbyStreamRef.current = null; }
      if (lobbyAudioCtxRef.current) { lobbyAudioCtxRef.current.close().catch(() => {}); lobbyAudioCtxRef.current = null; }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inLobby, consultationLoaded, selectedCam, selectedMic, consultation?.callMode, accessState.allowed, audioOnly, mediaRetry]);

  useEffect(() => {
    if (!inLobby || !navigator.mediaDevices?.addEventListener) return undefined;
    const refreshDevices = async () => {
      const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      const nextDevices = {
        cameras: list.filter((d) => d.kind === 'videoinput'),
        mics: list.filter((d) => d.kind === 'audioinput'),
        speakers: list.filter((d) => d.kind === 'audiooutput'),
      };
      setDevices(nextDevices);
      const next = reconcileMediaSelection(
        { camera: selectedCam, microphone: selectedMic, speaker: selectedSpeaker },
        { cameras: nextDevices.cameras, microphones: nextDevices.mics, speakers: nextDevices.speakers },
      );
      setSelectedCam(next.camera); setSelectedMic(next.microphone); setSelectedSpeaker(next.speaker);
    };
    navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
    return () => navigator.mediaDevices.removeEventListener('devicechange', refreshDevices);
  }, [inLobby, selectedCam, selectedMic, selectedSpeaker]);

  const toggleLobbyCam = () => {
    const on = !lobbyCamOn; setLobbyCamOn(on);
    lobbyStreamRef.current?.getVideoTracks().forEach((tr) => { tr.enabled = on; });
  };
  const toggleLobbyMic = () => {
    const on = !lobbyMicOn; setLobbyMicOn(on);
    lobbyStreamRef.current?.getAudioTracks().forEach((tr) => { tr.enabled = on; });
  };
  const joinCall = () => {
    if (permError || !lobbyStreamRef.current?.getAudioTracks().length) return;
    joinPrefsRef.current = { camId: selectedCam || liveIds.cam, micId: selectedMic || liveIds.mic, cam: !audioOnly && lobbyCamOn, mic: lobbyMicOn, audioOnly };
    setInLobby(false); // init-эффект поднимет звонок с выбранными устройствами
  };

  // Нажал «Принять» — он уже в разговоре; подготовку видит, только если камера или микрофон не дались
  const joinRef = useRef(joinCall);
  joinRef.current = joinCall;
  useEffect(() => { if (arrived?.answered && inLobby && mediaStatus === 'granted') joinRef.current(); }, [arrived, inLobby, mediaStatus]);

  const retryMedia = (withMeter = true) => {
    meterRequestedRef.current = withMeter;
    setMeterState(withMeter ? 'checking' : 'idle');
    setPermError(null);
    setMediaStatus('checking');
    setMediaRetry((value) => value + 1);
  };

  const continueAudioOnly = () => {
    setAudioFallback(true);
    setSelectedCam('');
    retryMedia(true);
  };

  // Экран телефона не гаснет, пока идёт звонок. Система снимает запрет при каждом сворачивании, поэтому берём заново
  useEffect(() => {
    if (inLobby || endSummary || !navigator.wakeLock) return undefined;
    let lock, over = false;
    const hold = () => {
      if (document.visibilityState !== 'visible') return;
      navigator.wakeLock.request('screen').then((l) => { if (over) l.release(); else lock = l; }).catch(() => {});
    };
    hold();
    document.addEventListener('visibilitychange', hold);
    return () => { over = true; document.removeEventListener('visibilitychange', hold); lock?.release().catch(() => {}); };
  }, [inLobby, endSummary]);

  // Initialize media and socket connection.
  // Init-эффект зависит от булевых флагов (загружено/не в лобби), а НЕ от объекта
  // consultation: иначе setConsultation (продление) пересоздавал бы эффект → обрыв.
  useEffect(() => {
    if (!consultationLoaded || error || inLobby || !accessState.allowed) return;
    // Prevent double-start from React StrictMode
    if (callStartedRef.current) return;
    callStartedRef.current = true;

    let socket = null;
    let stream = null;
    let cancelled = false;
    let guard = null;
    let silence = null;
    const online = () => {
      if (socket?.connected) socket.io.engine?.close(); // сеть сменилась: прежнее соединение уже мёртвое, хотя об этом ещё не знает
      else socket?.connect();
    };
    const leave = () => socket?.disconnect(); // закрыли вкладку: собеседник узнаёт сразу, а не через время ожидания обрыва

    const init = async () => {
      try {
        // Get local media stream с устройствами и состоянием, выбранными в лобби
        const prefs = joinPrefsRef.current;
        stream = await navigator.mediaDevices.getUserMedia(mediaConstraintsForCall(consultation.callMode, prefs));

        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }

        // Применяем выбор «камера/микрофон вкл/выкл» из лобби
        stream.getVideoTracks().forEach((tr) => { tr.enabled = prefs.cam; });
        stream.getAudioTracks().forEach((tr) => { tr.enabled = prefs.mic; });
        setVideoEnabled(!prefs.audioOnly && prefs.cam);
        setAudioEnabled(prefs.mic);

        localStreamRef.current = stream;
        stream.getTracks().forEach((track) => { track.onended = () => swapTrack(track.kind, true); }); // наушники вынули, камеру забрали
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }

        if (cancelled) return;

        // Connect to signaling server
        const token = authToken || localStorage.getItem('token');
        socket = io(API_URL, {
          auth: { token },
          transports: ['websocket', 'polling'],
        });
        socketRef.current = socket;
        window.addEventListener('online', online);
        window.addEventListener('pagehide', leave);

        // Войти в комнату заново: сервер сведёт обоих новым соединением
        const join = () => {
          socket.emit('join-room', { consultationId, seat: seatRef.current });
          clearTimeout(silence);
          silence = setTimeout(() => { if (socket.connected) socket.io.engine?.close(); }, 5000); // сервер молчит — связь с ним только кажется живой
        };
        // Сторож: соединения нет или оно застыло — сводим заново. Первым пробует тот, кто звал, второй ждёт, чтобы не мешать
        let badSince = 0;
        let nextTry = 0;
        let tries = 0;
        guard = setInterval(() => {
          const peer = peerRef.current;
          const now = Date.now();
          const frozen = peer?.connected && peer._pc?.iceConnectionState === 'disconnected';
          if (!peer || (peer.connected && !peer.destroyed && !frozen)) { badSince = 0; tries = 0; return; }
          badSince = badSince || now;
          const limit = (peer.destroyed ? 0 : frozen ? 5000 : 15000) + (peer.initiator ? 0 : 4000);
          if (now - badSince < limit || now < nextTry || !socket.connected) return;
          nextTry = now + 8000;
          tries += 1;
          if (tries > 3 && !wasConnectedRef.current) { stopCallTransport(false); setError('videoCall.peerError'); return; }
          join();
        }, 1000);
        socket.on('seat-free', join);

        socket.on('connect', () => {
          if (cancelled) return;
          setConnected(true);
          join();
          socket.emit('join-chat', { consultationId }); // чат в звонке — та же комната
        });
        socket.on('disconnect', (reason) => {
          clearTimeout(silence);
          if (!cancelled) setConnected(false);
          if (reason === 'io server disconnect' && !cancelled) setTimeout(() => socket.connect(), 250);
        });

        // Сообщение чата во время звонка
        socket.on('message-received', (msg) => {
          if (cancelled || !msg) return;
          setChatMessages((prev) => mergeChatMessages(prev, [msg]));
          if (!chatOpenRef.current && msg.senderId !== user?.id) setChatUnread((u) => u + 1);
          // Чат открыт — сообщение прочитано: отметит запрос истории, и бот не напишет о нём в Telegram
          if (chatOpenRef.current && msg.senderId !== user?.id) api.get(`/chat/${consultationId}/messages`, { params: { limit: 1 } }).catch(() => {});
        });

        // Запись разговора: просьба, согласие, стоп
        socket.on('transcript', ({ consultationId: about, ...next }) => {
          if (cancelled || about !== consultationId) return;
          applyRecord(next);
          if (next.status === 'declined' && next.askedBy === user?.id) toast.info(t('record.declined'));
        });

        // Состояние медиа собеседника (камера/микрофон вкл/выкл)
        socket.on('media-state', ({ audio, video }) => {
          if (!cancelled) setRemoteMedia({ audio: audio !== false, video: video !== false });
        });

        // ─── Продление по согласию ───
        // Пришло предложение продлить — показываем окошко для принятия
        socket.on('extend-request', ({ minutes, from }) => {
          // Игнорируем чужое предложение, если сами уже предлагаем/ждём ответ —
          // иначе одновременный обоюдный extend приводил бы к двойному продлению.
          if (!extensionAvailable) { socket.emit('extend-decline'); return; }
          if (cancelled || extendWaitingRef.current) return;
          setIncomingExtend({ minutes: minutes || 15, from });
        });
        // Собеседник принял наше предложение — применяем новые значения у себя
        socket.on('extend-accept', (data) => {
          if (cancelled) return;
          setExtendWaiting(false);
          if (data && data.duration) {
            setConsultation((prev) => (prev ? { ...prev, duration: data.duration, price: data.price } : prev));
            warnedRef.current = { five: false, one: false, up: false };
            toast.success(
              t('videoCall.extendedOk')
                .replace('{min}', data.minutes || EXTEND_MIN)
                .replace('{sum}', Number(data.addAmount || 0).toLocaleString(locale))
            );
          }
        });
        // Собеседник отклонил продление
        socket.on('extend-decline', () => {
          if (cancelled) return;
          setExtendWaiting(false);
          toast.info(t('videoCall.extendDeclined'));
        });

        socket.on('connect_error', (err) => {
          console.error('Socket connection error:', err.message);
          if (!cancelled && !socket.active) { // сервер не принял вход; обрыв сети socket.io переждёт сам
            stopCallTransport(false);
            setError('videoCall.connectError');
          }
        });

        // When other user is already in the room — we initiate the peer connection
        socket.on('room-users', ({ users, active = true, pair }) => {
          clearTimeout(silence);
          if (cancelled) return;
          if (!active) return;
          if (users.length > 0) {
            const remoteUser = users[0];
            setRemoteName(remoteUser.userName);
            setRingStatus(null);
            setRemoteLeft(false);
            createPeer(remoteUser.socketId, stream, true, pair);
          } else if (!wasConnectedRef.current && (!lastCallRef.current || ringStatusRef.current === 'ringing')) {
            // Мы зашли первыми — «звоним» собеседнику. Вернулись после обрыва — сами не перезваниваем: он мог отказаться или уже говорил с нами
            callOther();
          }
        });

        // Статус дозвона другой стороне
        socket.on('call-ringing', () => { if (!cancelled) setRingStatus('ringing'); });
        socket.on('call-offline', () => { if (!cancelled) setRingStatus('offline'); });
        socket.on('call-declined', ({ noAnswer } = {}) => { if (!cancelled) setRingStatus(noAnswer ? 'silent' : 'declined'); });

        socket.on('call-error', ({ code }) => { if (!cancelled && !wasConnectedRef.current) setError(`videoCall.access_${code}`); });
        // Взяли трубку: гудки прекращаются. Не дошёл до комнаты за минуту — снова можно позвонить
        socket.on('call-accepted', () => {
          if (cancelled) return;
          setRingStatus(null);
          setTimeout(() => { if (!cancelled && !peerRef.current && !wasConnectedRef.current) setRingStatus((status) => status || 'silent'); }, 60000);
        });

        // When another user joins — they will initiate, we respond
        socket.on('user-joined', ({ socketId, userName, userRole, pair }) => {
          if (cancelled) return;
          setRingStatus(null); // дозвонились — собеседник в комнате
          setRemoteLeft(false); // вернулся/подключился
          setRemoteName(userName);
          createPeer(socketId, stream, false, pair);
        });

        // Relay WebRTC signals — buffer if peer not ready yet
        socket.on('signal', ({ signal, pair }) => {
          if (cancelled) return;
          if (pair === pairRef.current && peerRef.current) {
            if (peerRef.current.destroyed) return;
            try {
              peerRef.current.signal(signal);
            } catch (e) {
              console.error('Error signaling peer:', e);
            }
          } else {
            // Buffer signal until peer is created
            pendingSignalsRef.current.push({ pair, signal });
          }
        });

        // User left
        socket.on('user-left', () => {
          if (cancelled) return;
          setPeerConnected(false);
          setShaky(false);
          setRemoteName('');
          setRemoteLeft(true); // собеседник вышел (не краткий обрыв)
          // Собеседник ушёл — закрываем диалоги продления (нельзя принять/ждать
          // продление, если оплачивать/подтверждать некому)
          setIncomingExtend(null);
          setExtendWaiting(false);
          if (remoteVideoRef.current) {
            remoteVideoRef.current.srcObject = null;
          }
          const gone = peerRef.current;
          peerRef.current = null;
          gone?.destroy();
        });

        // Call ended by other party
        socket.on('call-ended', () => {
          if (cancelled) return;
          if (remoteCallEndAction(user?.role) === 'request_client_confirmation') {
            stopCallTransport(false);
            setCompletionRequested(true);
          } else handleEndCall(false);
        });

        socket.on('error', () => {
          if (!cancelled && !wasConnectedRef.current) setError('videoCall.connectError'); // идущий разговор из-за ответа сервера не убираем
        });

        // Биллинг: оба в звонке → пошёл отсчёт до списания; кто-то вышел раньше 5 мин → сброс.
        socket.on('billing:call-started', ({ at, captureAfterMs }) => {
          if (!cancelled) {
            const startedAt = at || (consultation.callStartedAt ? new Date(consultation.callStartedAt).getTime() : null);
            if (startedAt) {
              setCallStartTime(startedAt);
              setBilling({ startedAt, captureAfterMs: captureAfterMs || 300000 });
            }
          }
        });
        socket.on('billing:call-paused', () => {
          if (!cancelled) setBilling(null);
        });
      } catch (err) {
        if (cancelled) return;
        const failure = classifyMediaError(err, { audioOnly });
        setPermError(failure);
        setMediaStatus(failure.reason);
        setInLobby(true);
        callStartedRef.current = false;
        console.error('Start call error:', err);
      }
    };

    init();

    // Cleanup on unmount (or StrictMode re-mount)
    return () => {
      cancelled = true;
      callStartedRef.current = false;
      clearInterval(guard);
      clearTimeout(silence);
      window.removeEventListener('online', online);
      window.removeEventListener('pagehide', leave);

      if (stream) {
        stream.getTracks().forEach((tr) => tr.stop());
      }
      // Останавливаем и захват экрана (иначе при уходе со страницы во время
      // шаринга без явного завершения он продолжает жить)
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach((tr) => tr.stop());
        screenStreamRef.current = null;
      }
      if (peerRef.current) {
        peerRef.current.destroy();
        peerRef.current = null;
      }
      if (socket) {
        socket.disconnect();
        socketRef.current = null;
      }
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
      clearTimeout(extendWaitRef.current); // таймаут ожидания продления
      pendingSignalsRef.current = [];
      localStreamRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consultationLoaded, consultationId, inLobby, authToken]);

  // Toggle audio
  // Мини-режим: видео собеседника в плавающем окне (браузерный Picture-in-Picture)
  const togglePiP = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (remoteVideoRef.current && document.pictureInPictureEnabled) {
        await remoteVideoRef.current.requestPictureInPicture();
      } else {
        toast.info(t('videoCall.pipUnsupported'));
      }
    } catch (e) {
      toast.info(t('videoCall.pipUnsupported'));
    }
  };

  // Подключаем удалённый поток к <video>, КОГДА он смонтирован. Элемент рендерится
  // только при peerConnected, а поток приходит в peer.on('stream') ДО этого флага —
  // поэтому присваиваем srcObject здесь, после появления элемента в DOM. Без этого
  // большой тайл собеседника оставался чёрным (поток есть, но не привязан к элементу).
  useEffect(() => {
    if (!peerConnected) return;
    const el = remoteVideoRef.current;
    const stream = remoteStreamRef.current;
    if (!el || !stream) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    // play() на случай строгой autoplay-политики (Safari): жест пользователя уже был
    playMediaElement(el).then((played) => setPlaybackBlocked(!played));
  }, [peerConnected, remoteMedia.video]);

  const recoverRemotePlayback = async () => {
    const played = await playMediaElement(remoteVideoRef.current);
    setPlaybackBlocked(!played);
  };

  // Применяем выбранный динамик к элементу с аудио собеседника (setSinkId —
  // Chrome/Edge; в Safari/Firefox метода нет → тихо игнорируем). Пустой id = дефолт.
  const applySinkId = useCallback((deviceId) => {
    const el = remoteVideoRef.current;
    if (!el || typeof el.setSinkId !== 'function' || !deviceId) return;
    el.setSinkId(deviceId).catch(() => {});
  }, []);

  // Переключаем динамик и во время звонка (не только в лобби)
  useEffect(() => {
    applySinkId(selectedSpeaker);
  }, [selectedSpeaker, peerConnected, applySinkId]);

  // Сообщаем собеседнику своё состояние (микрофон/камера) по факту стримов
  const emitMediaState = () => {
    const s = localStreamRef.current;
    const audio = s?.getAudioTracks()[0]?.enabled ?? true;
    const video = audioOnly ? false : (s?.getVideoTracks()[0]?.enabled ?? true);
    socketRef.current?.emit('media-state', { audio, video });
  };

  const toggleAudio = () => {
    if (localStreamRef.current) {
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        setAudioEnabled(audioTrack.enabled);
        emitMediaState();
      }
    }
  };

  // Перезвонить — повторный вызов собеседника после отклонения/недозвона
  const retryCall = () => {
    if (socketRef.current) callOther();
  };

  // Предлагаем продление собеседнику (применяется только после его согласия)
  const proposeExtend = () => {
    if (!socketRef.current || !extensionAvailable) return;
    socketRef.current.emit('extend-request', { minutes: EXTEND_MIN });
    setExtendOpen(false);
    setExtendWaiting(true);
    clearTimeout(extendWaitRef.current);
    extendWaitRef.current = setTimeout(() => setExtendWaiting(false), 30000);
  };

  // Применяем продление у себя из ответа бэкенда
  const applyExtendResult = (data) => {
    setConsultation((prev) => (prev ? { ...prev, duration: data.duration, price: data.price } : prev));
    warnedRef.current = { five: false, one: false, up: false };
    toast.success(
      t('videoCall.extendedOk')
        .replace('{min}', data.minutes || EXTEND_MIN)
        .replace('{sum}', Number(data.addAmount || 0).toLocaleString(locale))
    );
  };

  // Принять входящее предложение продления: применяем на сервере (доплата
  // клиента) и сообщаем инициатору новыми значениями.
  const acceptIncomingExtend = async () => {
    if (!incomingExtend || !extensionAvailable) return;
    setExtending(true);
    try {
      const res = await api.post(`/video/consultation/${consultationId}/extend`, { minutes: incomingExtend.minutes, amount: consultation?.extensionAmount });
      applyExtendResult(res.data || {});
      socketRef.current?.emit('extend-accept', res.data || {});
      setIncomingExtend(null);
    } catch (e) {
      // ставка сменилась посреди разговора: показываем новую сумму, решать снова человеку
      if (e.response?.data?.code === 'EXTENSION_AMOUNT_CHANGED') setConsultation((prev) => ({ ...prev, extensionAmount: e.response.data.extensionAmount }));
      toast.error(safeRequestError(e, t('videoCall.extendErr'), { language, t }));
    } finally {
      setExtending(false);
    }
  };

  const declineIncomingExtend = () => {
    socketRef.current?.emit('extend-decline');
    setIncomingExtend(null);
  };

  // Отправка сообщения в чат во время звонка
  const sendChat = async () => {
    const text = chatInput.trim();
    if (!text || chatSending) return;
    const pending = pendingChatRef.current?.text === text
      ? pendingChatRef.current
      : { text, clientMessageId: createClientMessageId() };
    pendingChatRef.current = pending;
    setChatSending(true);
    try {
      const message = await sendChatMessage({
        socket: socketRef.current,
        api,
        consultationId,
        text,
        clientMessageId: pending.clientMessageId,
      });
      setChatMessages((prev) => mergeChatMessages(prev, [message]));
      pendingChatRef.current = null;
      setChatInput((current) => (current.trim() === text ? '' : current));
    } catch (sendError) {
      toast.error(t('chat.sendError'));
    } finally {
      setChatSending(false);
    }
  };

  // Toggle video
  const toggleVideo = () => {
    if (localStreamRef.current) {
      const videoTrack = localStreamRef.current.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled;
        setVideoEnabled(videoTrack.enabled);
        emitMediaState();
      }
    }
  };

  // Остановить показ экрана (только рефы + setState — без stale-closure, чтобы
  // безопасно вызываться из screenTrack.onended при системной «Остановить показ»)
  const stopScreenShare = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((tr) => tr.stop());
      screenStreamRef.current = null;
    }
    const videoTrack = localStreamRef.current?.getVideoTracks()[0];
    if (peerRef.current && videoTrack) {
      const senders = peerRef.current._pc?.getSenders();
      const videoSender = senders?.find((s) => s.track?.kind === 'video');
      if (videoSender) videoSender.replaceTrack(videoTrack);
    }
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    setScreenSharing(false);
  }, []);

  // Toggle screen sharing
  const toggleScreenShare = async () => {
    if (screenSharing) {
      stopScreenShare();
    } else {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        toast.error(t('videoCall.screenShareUnsupported'));
        return;
      }
      try {
        const screenStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
        });
        screenStreamRef.current = screenStream;

        const screenTrack = screenStream.getVideoTracks()[0];
        if (peerRef.current) {
          const senders = peerRef.current._pc?.getSenders();
          const videoSender = senders?.find((s) => s.track?.kind === 'video');
          if (videoSender) {
            videoSender.replaceTrack(screenTrack);
          }
        }
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = screenStream;
        }

        // Системная кнопка «Остановить показ» → чистый стоп (не открывать пикер заново)
        screenTrack.onended = () => {
          stopScreenShare();
        };

        setScreenSharing(true);
      } catch (err) {
        console.error('Screen share error:', err);
        // Отмену пользователем (закрыл диалог выбора) молчим, прочее — сообщаем
        if (err.name !== 'NotAllowedError' && err.name !== 'AbortError') {
          toast.error(t('videoCall.screenShareError'));
        }
      }
    }
  };

  // Toggle fullscreen (кросс-браузерно; состояние синхронит fullscreenchange-эффект)
  const toggleFullscreen = () => {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (!fsEl) {
      const el = containerRef.current;
      const req = el && (el.requestFullscreen || el.webkitRequestFullscreen);
      if (req) {
        try { const p = req.call(el); if (p && p.catch) p.catch(() => {}); } catch (e) { /* не поддержано */ }
      }
    } else {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) {
        try { const p = exit.call(document); if (p && p.catch) p.catch(() => {}); } catch (e) { /* noop */ }
      }
    }
  };

  // Горячие клавиши во время звонка: M — микрофон, V — камера, S — показ экрана,
  // F — во весь экран, P — мини-режим, ? — шпаргалка. Слушатель вешаем один раз;
  // актуальные обработчики читаем из рефа (не пересоздают listener каждый рендер).
  // Игнорируем ввод в текстовых полях (чат) и лобби.
  const shortcutActionsRef = useRef(null);
  shortcutActionsRef.current = { toggleAudio, toggleVideo, toggleScreenShare, toggleFullscreen, togglePiP, inLobby };
  useEffect(() => {
    const onKey = (e) => {
      const a = shortcutActionsRef.current;
      if (!a || a.inLobby) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = e.target;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      switch (e.key.toLowerCase()) {
        case 'm': e.preventDefault(); a.toggleAudio(); break;
        case 'v': e.preventDefault(); a.toggleVideo(); break;
        case 's': e.preventDefault(); a.toggleScreenShare(); break;
        case 'f': e.preventDefault(); a.toggleFullscreen(); break;
        case 'p': e.preventDefault(); a.togglePiP(); break;
        case '?': e.preventDefault(); setShortcutsOpen((o) => !o); break;
        default: break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Determine the other party's name
  const otherPartyName = consultation
    ? user?.role === 'lawyer'
      ? consultation.client?.name
      : consultation.lawyer?.name
    : '';

  const person = otherPartyName || remoteName || t('videoCall.participant');
  const otherParty = user?.role === 'lawyer' ? consultation?.client : consultation?.lawyer;
  const surcharge = consultation?.extensionAmount || 0; // сумму считает сервер: по ней же он и начислит

  if (loading) return <div className="meet meet-page"><div className="meet-over"><p className="dim" role="status">{t('videoCall.connecting')}</p></div></div>;

  if (error) {
    return (
      <div className="meet meet-page"><div className="meet-over">
        <h1>{t('videoCall.connectionError')}</h1>
        <p className="dim" role="alert" style={{ marginTop: 10 }}>{error.startsWith?.('videoCall.') ? t(error) : error}</p>
        <div className="meet-row-do"><button type="button" className="meet-go" onClick={() => navigate(-1)}>{t('videoCall.goBack')}</button></div>
      </div></div>
    );
  }

  if (consultation && !accessState.allowed && inLobby) {
    const key = `videoCall.access_${accessState.code}`;
    const translated = t(key);
    return (
      <div className="meet meet-page"><div className="meet-over">
        <h1>{t('videoCall.accessTitle')}</h1>
        <p className="dim" style={{ marginTop: 10 }}>{translated === key ? t('videoCall.access_UNAVAILABLE') : translated}</p>
        <div className="meet-row-do">
          <button type="button" className="meet-go" onClick={loadConsultation}>{t('videoCall.retryAccess')}</button>
          <button type="button" className="meet-link" onClick={() => navigate(-1)}>{t('videoCall.goBack')}</button>
        </div>
      </div></div>
    );
  }

  // Status label shown in the top bar (design: dot + "Соединено · timer")
  const ringText = ringStatus === 'offline'
    ? t('call.calleeOffline')
    : ringStatus === 'declined'
    ? t('call.calleeDeclined')
    : ringStatus === 'silent'
    ? t('call.calleeSilent')
    : ringStatus === 'ringing'
    ? t('call.calling')
    : null;
  // Обратный отсчёт от забронированной длительности (duration в минутах)
  const bookedSeconds = (consultation?.duration || 60) * 60;
  const remaining = bookedSeconds - callDuration;
  const overtime = remaining < 0;
  const timeText = overtime
    ? `${t('videoCall.overtime')} +${formatDuration(-remaining)}`
    : `${t('videoCall.timeLeft')} ${formatDuration(remaining)}`;
  const timeColor = overtime ? '#D9534F' : remaining <= 300 ? '#C4A35A' : '#C9A980';

  // Биллинг (модель B): отсчёт до списания. Пересчитывается каждый тик callDuration.
  const billingRemainingMs = billing ? Math.max(0, billing.startedAt + billing.captureAfterMs - Date.now()) : null;
  const billingCharged = billing && billingRemainingMs === 0;

  // Различаем «собеседник вышел» (насовсем) и краткий обрыв («переподключение»)
  const reconnecting = wasConnectedRef.current && !remoteLeft && (!peerConnected || shaky);
  const statusText = peerConnected && !reconnecting
    ? timeText
    : remoteLeft
    ? t('videoCall.remoteLeft')
    : reconnecting
    ? t('videoCall.reconnecting')
    : connected
    ? (ringText || t('videoCall.waiting'))
    : t('videoCall.connecting');
  const statusDotColor = peerConnected && !reconnecting ? (overtime ? '#D9534F' : '#7A9A6B') : (remoteLeft || reconnecting) ? '#D9534F' : '#C4A35A';

  // ─── После встречи: юрист пишет итог, клиент знает, где он появится ───
  if (endSummary) return <CallOver consultation={consultation} seconds={endSummary.seconds} lawyer={user?.role === 'lawyer'} />;

  // ─── Экран подготовки (лобби) ───
  if (inLobby) {
    const permissionKey = permError ? `videoCall.media_${permError.device}_${permError.reason}` : '';
    const startAt = consultation?.scheduledStartAt;
    const picks = [
      !audioOnly && devices.cameras.length > 1 && ['videoCall.selectCamera', selectedCam || liveIds.cam, setSelectedCam, devices.cameras, 'videoCall.camera'],
      devices.mics.length > 1 && ['videoCall.selectMic', selectedMic || liveIds.mic, setSelectedMic, devices.mics, 'videoCall.mic'],
      devices.speakers.length > 1 && typeof document.createElement('video').setSinkId === 'function' && ['videoCall.selectSpeaker', selectedSpeaker, setSelectedSpeaker, devices.speakers, 'videoCall.speaker'],
    ].filter(Boolean);
    return (
      <div className="meet meet-page"><div className="meet-lobby">
        <div className="meet-mirror">
          {!audioOnly && <video data-testid="lobby-video" ref={lobbyVideoRef} autoPlay playsInline muted style={{ visibility: lobbyCamOn && !permError ? 'visible' : 'hidden' }} />}
          {permError
            ? <div className="meet-mirror-text"><p role="alert">{t(permissionKey)}</p><p className="dim">{t('videoCall.permHint')}</p></div>
            : (audioOnly || !lobbyCamOn) && <div className="meet-mirror-text">{audioOnly ? <CallOutlined sx={{ fontSize: 44 }} /> : <VideocamOffOutlined sx={{ fontSize: 36 }} />}{!audioOnly && t('videoCall.camOff')}</div>}
          {!permError && <div className="meet-level" role="progressbar" aria-label={t('videoCall.micLevel')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={lobbyMicOn ? micLevel : 0} style={{ width: `${lobbyMicOn ? micLevel : 0}%` }} />}
          <div className="meet-mirror-do">
            <button type="button" className={`meet-btn${lobbyMicOn ? '' : ' off'}`} aria-label={t('videoCall.toggleMic')} aria-pressed={!lobbyMicOn} onClick={toggleLobbyMic}>{lobbyMicOn ? <MicOutlined /> : <MicOffOutlined />}</button>
            {!audioOnly && <button type="button" className={`meet-btn${lobbyCamOn ? '' : ' off'}`} aria-label={t('videoCall.toggleCamera')} aria-pressed={!lobbyCamOn} onClick={toggleLobbyCam}>{lobbyCamOn ? <VideocamOutlined /> : <VideocamOffOutlined />}</button>}
          </div>
        </div>
        <div>
          <p className="dim">{audioOnly ? t('videoCall.audioCall') : t('videoCall.lobbyTitle')}</p>
          <h1>{t('trip.with', { name: otherPartyName || t('videoCall.participant') })}</h1>
          <p className="dim" style={{ marginTop: 8 }}>{[startAt && t('trip.starts', { when: nearDate(startAt, language).toLowerCase() }), `${consultation?.duration || 60} ${t('videoCall.min')}`].filter(Boolean).join(' · ')}</p>
          {consultation?.question && <p className="meet-about" title={consultation.question}>{consultation.question}</p>}
          <p role="status" data-testid="media-permission-state" className="dim" style={{ marginTop: 18 }}>{mediaStatus === 'granted' && !audioOnly ? t('trip.allReady') : t(`videoCall.permission_${mediaStatus}`)}</p>
          {!permError && meterState !== 'active' && <button type="button" className="meet-link" onClick={() => retryMedia(true)}>{meterState === 'suspended' ? t('videoCall.meterSuspended') : meterState === 'unsupported' ? t('videoCall.meterUnsupported') : t('videoCall.testMic')}</button>}
          {!permError && picks.length > 0 && <details><summary>{t('trip.devices')}</summary>{picks.map(([label, value, set, list, name]) => (
            <select key={label} aria-label={t(label)} value={value} onChange={(e) => set(e.target.value)}>
              {name === 'videoCall.speaker' && <option value="">{t('videoCall.speakerDefault')}</option>}
              {list.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{d.label || `${t(name)} ${i + 1}`}</option>)}
            </select>))}</details>}
          <div className="meet-row-do">
            {permError && <button type="button" className="meet-go" onClick={() => retryMedia(true)}>{t('videoCall.retryMedia')}</button>}
            {permError?.canUseAudioOnly && !nativeAudioOnly && <button type="button" className="meet-link" onClick={continueAudioOnly}>{t('videoCall.continueAudioOnly')}</button>}
            {!permError && <button type="button" className="meet-go" disabled={!lobbyStreamRef.current?.getAudioTracks().length} onClick={joinCall}>{t('videoCall.joinCall')}</button>}
            <button type="button" className="meet-link" onClick={() => navigate(-1)}>{t('videoCall.cancel')}</button>
          </div>
        </div>
      </div></div>
    );
  }

  return (
    <div ref={containerRef} className="meet meet-call">
      <div className="meet-stage">
        {peerConnected && <div className={`meet-time${overtime ? ' late' : ''}`} role="progressbar" aria-label={t('trip.progress', { n: Math.floor(callDuration / 60), of: Math.round(bookedSeconds / 60) })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((callDuration / bookedSeconds) * 100))}><i style={{ width: `${Math.min(100, (callDuration / bookedSeconds) * 100)}%` }} /></div>}
        {peerConnected && <div className="meet-top" style={{ '--dot': statusDotColor }}>
          <b>{person}</b>
          <span aria-live="off" style={overtime || remaining <= 300 ? { color: timeColor, fontWeight: 600 } : undefined}>
            {statusText}
            {/* предупреждаем о списании, только когда оплата ещё впереди */}
            {billing && !consultation?.paid && consultation?.price > 0 && ` · ${billingCharged ? t('videoCall.billCharged') : `${t('videoCall.billIn')} ${formatDuration(Math.ceil(billingRemainingMs / 1000))}`}`}
            {record.status === 'recording' && <span className="meet-rec" role="status">{t('record.on')}</span>}
            {quality === 'poor' && ` · ${t('videoCall.qPoor')}`}
          </span>
        </div>}
        {/* Remote video (fills area) */}
        {peerConnected ? (
          <>
            <video
              data-testid="remote-video"
              ref={remoteVideoRef}
              autoPlay
              playsInline
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                visibility: !audioOnly && remoteMedia.video ? 'visible' : 'hidden',
              }}
              onPlaying={() => setPlaybackBlocked(false)}
            />
            {playbackBlocked && (
              <button type="button" className="meet-go meet-sound" onClick={recoverRemotePlayback}>{t('videoCall.playRemoteMedia')}</button>
            )}
            {/* Камера собеседника выключена → аватар вместо чёрного кадра */}
            {(audioOnly || !remoteMedia.video) && (
              <div className="meet-who over">
                <CallSign still name={person} photo={resolvePublicAssetUrl(otherParty?.avatar)} />
                {!audioOnly && <p className="dim">{t('videoCall.remoteCameraOff')}</p>}
              </div>
            )}
            {!remoteMedia.audio && <div className="meet-muted" role="status"><MicOffOutlined />{t('videoCall.remoteMicOff')}</div>}
          </>
        ) : (
          <div className="meet-who">
            <CallSign still={remoteLeft || ['declined', 'offline', 'silent'].includes(ringStatus)} name={person} photo={resolvePublicAssetUrl(otherParty?.avatar)} />
            <h1>{person}</h1>
            <p className="dim" role="status">{statusText}</p>
            {remoteLeft
              ? <button type="button" className="meet-go" onClick={() => handleEndCall(true)}>{t('videoCall.finish')}</button>
              : ['declined', 'offline', 'silent'].includes(ringStatus) && <button type="button" className="meet-go" onClick={retryCall}>{t('call.callBack')}</button>}
          </div>
        )}

        {!audioOnly && <div className="meet-self">
          <video data-testid="local-video" ref={localVideoRef} autoPlay playsInline muted aria-label={t('videoCall.you')} style={{ display: videoEnabled ? 'block' : 'none' }} />
          {!videoEnabled && <p>{t('videoCall.cameraOff')}</p>}
        </div>}

        <div className="meet-dock" role="toolbar" aria-label={t('videoCall.moreControls')}>
          <button type="button" className={`meet-btn${audioEnabled ? '' : ' off'}`} aria-label={t('videoCall.toggleMic')} title={t('videoCall.toggleMic')} aria-pressed={!audioEnabled} onClick={toggleAudio}>{audioEnabled ? <MicOutlined /> : <MicOffOutlined />}</button>
          {!audioOnly && <button type="button" className={`meet-btn${videoEnabled ? '' : ' off'}`} aria-label={t('videoCall.toggleCamera')} title={t('videoCall.toggleCamera')} aria-pressed={!videoEnabled} onClick={toggleVideo}>{videoEnabled ? <VideocamOutlined /> : <VideocamOffOutlined />}</button>}
          {!audioOnly && wideScreen && <button type="button" className={`meet-btn${screenSharing ? ' on' : ''}`} aria-label={t('videoCall.toggleScreen')} title={t('videoCall.toggleScreen')} aria-pressed={screenSharing} onClick={toggleScreenShare}>{screenSharing ? <StopScreenShareOutlined /> : <ScreenShareOutlined />}</button>}
          <Badge badgeContent={chatUnread} color="error" overlap="circular">
            <button type="button" className={`meet-btn${chatOpen ? ' on' : ''}`} aria-label={t('videoCall.toggleChat')} title={t('videoCall.toggleChat')} aria-pressed={chatOpen} onClick={() => setChatOpen((o) => !o)}><ChatBubbleOutline /></button>
          </Badge>
          <button type="button" className={`meet-btn${moreAnchor ? ' on' : ''}`} aria-label={t('videoCall.moreControls')} title={t('videoCall.moreControls')} aria-haspopup="menu" aria-expanded={Boolean(moreAnchor)} onClick={(event) => setMoreAnchor(event.currentTarget)}><MoreVertOutlined /></button>
          <button type="button" className="meet-end" aria-label={t('videoCall.endCall')} disabled={endPending} onClick={requestEndCall}>{t('trip.finish')}</button>
        </div>
      </div>

      <Menu anchorEl={moreAnchor} open={Boolean(moreAnchor)} onClose={() => setMoreAnchor(null)} container={() => containerRef.current} anchorOrigin={{ vertical: 'top', horizontal: 'center' }} transformOrigin={{ vertical: 'bottom', horizontal: 'center' }} BackdropProps={{ sx: { bgcolor: 'transparent !important', backdropFilter: 'none !important' } }} PaperProps={{ className: 'meet', sx: { mt: -1.5, bgcolor: 'var(--surface) !important', borderRadius: '20px', outline: 'none', '& .MuiMenuItem-root': { color: 'var(--text) !important', minHeight: 46 } } }} MenuListProps={{ 'aria-label': t('videoCall.moreControls') }}>
        {!audioOnly && !wideScreen && <MenuItem onClick={() => { setMoreAnchor(null); toggleScreenShare(); }}>{screenSharing ? t('videoCall.stopScreen') : t('videoCall.toggleScreen')}</MenuItem>}
        {!audioOnly && devices.cameras.length > 1 && <MenuItem onClick={() => { setMoreAnchor(null); switchCamera(); }}>{t('videoCall.switchCamera')}</MenuItem>}
        <MenuItem onClick={() => { setMoreAnchor(null); toggleFullscreen(); }}>{t('videoCall.toggleFullscreen')}</MenuItem>
        {peerConnected && <MenuItem onClick={() => { setMoreAnchor(null); togglePiP(); }}>{t('videoCall.pip')}</MenuItem>}
        {CALL_RECORD_SHOWN && peerConnected && record.available && !['processing', 'ready', 'failed'].includes(record.status) && <MenuItem disabled={record.status === 'asked'} onClick={() => { setMoreAnchor(null); recordDo(record.status === 'recording' ? 'stop' : 'ask', { language }); }}>{t(record.status === 'recording' ? 'record.stop' : 'record.start')}</MenuItem>}
        {extensionAvailable && <MenuItem onClick={() => { setMoreAnchor(null); setExtendOpen(true); }}>{t('videoCall.extend')}</MenuItem>}
        {wideScreen && <MenuItem onClick={() => { setMoreAnchor(null); setShortcutsOpen(true); }}>{t('videoCall.shortcuts')}</MenuItem>}
      </Menu>

      <Dialog open={Boolean(endError)} aria-labelledby="end-error-title" maxWidth="xs" fullWidth PaperProps={{ className: 'meet meet-ask', sx: consultationDialogPaperSx }} sx={{ zIndex: 10000 }}>
        <h2 id="end-error-title">{endError && t(endError.translationKey)}</h2>
        <div className="meet-row-do"><button type="button" className="meet-go" disabled={endPending} onClick={() => handleEndCall(false)}>{endPending ? t('videoCall.ending') : t('videoCall.retryEnd')}</button></div>
      </Dialog>

      <Dialog open={completionRequested} onClose={() => { if (!endedRef.current) setCompletionRequested(false); }} aria-labelledby="confirm-call-completion-title" maxWidth="xs" fullWidth PaperProps={{ className: 'meet meet-ask', sx: consultationDialogPaperSx }} sx={{ zIndex: 10000 }}>
          <h2 id="confirm-call-completion-title">{t('trip.confirmEnd')}</h2>
          <p className="dim" style={{ marginTop: 8 }}>{t('trip.confirmEndText')}</p>
          <div className="meet-row-do">
            <button type="button" className="meet-go" disabled={endPending} onClick={() => handleEndCall(!endedRef.current)}>{endPending ? t('videoCall.ending') : t('trip.confirmYes')}</button>
            <button type="button" className="meet-link" onClick={() => (endedRef.current ? navigate(`/consultations/${consultationId}`) : setCompletionRequested(false))}>{t('trip.notYet')}</button>
          </div>
      </Dialog>

      <Dialog open={peerConnected && record.status === 'asked' && record.askedBy !== user?.id} aria-labelledby="record-ask-title" maxWidth="xs" fullWidth PaperProps={{ className: 'meet meet-ask', sx: consultationDialogPaperSx }} sx={{ zIndex: 10000 }}>
          <h2 id="record-ask-title">{t('record.askTitle')}</h2>
          <p className="dim" style={{ marginTop: 8 }}>{t('record.askText', { name: person })}</p>
          <div className="meet-row-do">
            <button type="button" className="meet-go" onClick={() => recordDo('answer', { yes: true })}>{t('record.yes')}</button>
            <button type="button" className="meet-link" onClick={() => recordDo('answer', { yes: false })}>{t('record.no')}</button>
          </div>
      </Dialog>

      {/* ─── Шпаргалка горячих клавиш ─── */}
      <Dialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} aria-labelledby="shortcuts-title" maxWidth="xs" fullWidth PaperProps={{ className: 'meet meet-ask', sx: consultationDialogPaperSx }} sx={{ zIndex: 10000 }}>
        <h2 id="shortcuts-title">{t('videoCall.shortcuts')}</h2>
        <dl className="meet-keys">
          {[['M', 'shortcutMic'], ['V', 'shortcutCam'], ['S', 'shortcutScreen'], ['F', 'shortcutFull'], ['P', 'shortcutPip'], ['?', 'shortcutHelp']].map(([key, label]) => <div key={key}><dt><kbd>{key}</kbd></dt><dd>{t(`videoCall.${label}`)}</dd></div>)}
        </dl>
        <div className="meet-row-do"><button type="button" className="meet-link" onClick={() => setShortcutsOpen(false)}>{t('videoCall.closeShortcuts')}</button></div>
      </Dialog>

      {/* ─── In-call chat panel ─── */}
      {chatOpen && (
        <div className="meet-chat" role="complementary" aria-label={t('videoCall.chatTitle')}>
          <header><h2>{t('videoCall.chatTitle')}</h2><button type="button" className="meet-btn" data-close aria-label={t('videoCall.closeChat')} onClick={() => setChatOpen(false)}><CloseOutlined /></button></header>
          <div className="meet-lines">
            {chatMessages.length === 0 && <p className="dim">{t('videoCall.chatEmpty')}</p>}
            {chatMessages.map((m) => <p key={m.id} className={m.senderId === user?.id ? 'mine' : undefined}>{m.text}</p>)}
            <div ref={chatEndRef} />
          </div>
          <form onSubmit={(e) => { e.preventDefault(); sendChat(); }}>
            <input value={chatInput} disabled={chatSending} onChange={(e) => setChatInput(e.target.value)} placeholder={t('videoCall.chatPlaceholder')} aria-label={t('videoCall.chatPlaceholder')} />
            <button type="submit" className="meet-btn on" aria-label={t('chat.send')} disabled={!chatInput.trim() || chatSending}><SendOutlined /></button>
          </form>
        </div>
      )}

      {/* ─── Диалог предложения продления (выбор 15/30) ─── */}
      <Dialog open={extendOpen} onClose={() => setExtendOpen(false)} aria-labelledby="extend-consultation-title" maxWidth="xs" fullWidth PaperProps={{ className: 'meet meet-ask', sx: consultationDialogPaperSx }} sx={{ zIndex: 10000 }}>
        <h2 id="extend-consultation-title">{t('videoCall.extendBy').replace('{min}', EXTEND_MIN)}</h2>
        {surcharge > 0 && <p className="meet-sum">{t('videoCall.extendSurcharge')}: {surcharge.toLocaleString(locale)} {t('videoCall.sum')}</p>}
        <p className="dim">{t('videoCall.extendNeedsConsent')}</p>
        <div className="meet-row-do">
          <button type="button" className="meet-go" onClick={proposeExtend}>{t('videoCall.extendPropose')}</button>
          <button type="button" className="meet-link" onClick={() => setExtendOpen(false)}>{t('videoCall.cancel')}</button>
        </div>
      </Dialog>

      {/* ─── Входящее предложение продления ─── */}
      <Dialog open={!!incomingExtend} onClose={() => !extending && declineIncomingExtend()} aria-labelledby="incoming-extension-title" maxWidth="xs" fullWidth PaperProps={{ className: 'meet meet-ask', sx: consultationDialogPaperSx }} sx={{ zIndex: 10000 }}>
        {incomingExtend && <>
          <h2 id="incoming-extension-title">{t('videoCall.extendIncoming').replace('{name}', incomingExtend.from || person).replace('{min}', incomingExtend.minutes)}</h2>
          {surcharge > 0 && <p className="meet-sum">{t('videoCall.extendSurcharge')}: {surcharge.toLocaleString(locale)} {t('videoCall.sum')}</p>}
          <div className="meet-row-do">
            <button type="button" className="meet-go" onClick={acceptIncomingExtend} disabled={extending}>{extending ? t('videoCall.extendWait') : t('videoCall.accept')}</button>
            <button type="button" className="meet-link" onClick={declineIncomingExtend} disabled={extending}>{t('videoCall.decline')}</button>
          </div>
        </>}
      </Dialog>

      {/* Индикатор ожидания ответа на продление */}
      {extendWaiting && <p className="meet-note" role="status">{t('videoCall.extendWaiting')}</p>}
    </div>
  );
};

export default VideoCallPage;
