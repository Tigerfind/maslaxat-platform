import React, { useState, useEffect, useRef, useCallback, useLayoutEffect } from 'react';
import { useParams, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  Box,
  Typography,
  TextField,
  IconButton,
  CircularProgress, Button, Menu, MenuItem,
} from '@mui/material';
import { ArrowBackOutlined, SendOutlined, FolderOpenOutlined, MoreVertOutlined } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import io from 'socket.io-client';
import api from '../../services/api';
import { useTranslation } from '../../i18n';
import { useBack } from '../../utils/useBack';
import CaseDocuments from '../../components/Consultations/CaseDocuments';
import ErrorState from '../../components/UI/ErrorState';
import { createClientMessageId, firstReply, isConsultationWritable, mergeChatMessages, normalizeMessagePage, sendChatMessage } from '../../utils/chatMessages';
import { localeForLanguage } from '../../utils/consultationLocale';
import { meetLogo } from '../../components/Brand/Logo';
import QuickReplies from '../../components/Chat/QuickReplies';
import ReportDialog from '../../components/Chat/ReportDialog';
import './talk.css';

// socket.io на корне хоста; VITE_API_URL в проде содержит /api — срезаем.
const API_URL = (import.meta.env.VITE_API_URL || `${window.location.origin}/api`).replace(/\/api\/?$/, '');

// Заблокированные собеседники (App Store 1.2). Пока сервер не умеет блокировать, список живёт на телефоне,
// уходит в настройки аккаунта (blockedUsers; сервер примет после ветки server/chat-block) и админу обращением.
// shortcut: блок только на этом устройстве и только скрывает сообщения, пока server/chat-block не выложен.
const BLOCKED_KEY = 'blockedUsers';
const readBlocked = () => { try { return JSON.parse(localStorage.getItem(BLOCKED_KEY)) || []; } catch (e) { return []; } };

const ChatPage = () => {
  const { consultationId } = useParams();
  const { t, language } = useTranslation();
  const { user, token: authToken } = useSelector((state) => state.auth);
  const goBack = useBack(user?.role === 'lawyer' ? '/lawyer/consultations' : `/consultations/${consultationId}`);
  const userIdRef = useRef(user?.id); // обработчик сокета живёт дольше одного рендера
  userIdRef.current = user?.id;
  const [messages, setMessages] = useState([]);
  // Заготовка вопроса, с которой сюда приводят из уведомления («Есть вопрос по плану»): человек дописывает и отправляет сам
  const [newMessage, setNewMessage] = useState(useLocation().state?.draft || '');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [sending, setSending] = useState(false);
  const [typingUser, setTypingUser] = useState(null);
  const [consultation, setConsultation] = useState(null);
  const [docsOpen, setDocsOpen] = useState(false);
  const [menuAt, setMenuAt] = useState(null);
  const [reporting, setReporting] = useState(false);
  const [blockedIds, setBlockedIds] = useState(readBlocked);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [nextCursor, setNextCursor] = useState(null);
  const [hasMore, setHasMore] = useState(false);
  const [earlierLoading, setEarlierLoading] = useState(false);
  const [earlierError, setEarlierError] = useState(false);
  const [viewport, setViewport] = useState(() => ({ height: window.visualViewport?.height || window.innerHeight, top: window.visualViewport?.offsetTop || 0 }));
  const messagesEndRef = useRef(null);
  const messagesScrollRef = useRef(null);
  const prependScrollHeightRef = useRef(null);
  const skipNextAutoScrollRef = useRef(false);
  const socketRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const pendingMessageRef = useRef(null);

  const scrollToBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  // Load consultation info and messages
  const loadData = useCallback(async () => {
      try {
        setLoading(true);
        setLoadError(null);
        setConsultation(null);
        const [messagesRes, consultationRes] = await Promise.all([
          api.get(`/chat/${consultationId}/messages`),
          api.get(`/consultations/${consultationId}`),
        ]);
         const page = normalizeMessagePage(messagesRes.data);
         setMessages((current) => mergeChatMessages(page.messages, current));
         setNextCursor(page.nextCursor);
         setHasMore(page.hasMore);
        if (consultationRes?.data?.consultation) {
          setConsultation(consultationRes.data.consultation);
        }
      } catch (err) {
        console.error('Error loading chat:', err);
        setLoadError(err);
      } finally {
        setLoading(false);
      }
  }, [consultationId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    const online = () => setOffline(false);
    const offlineHandler = () => setOffline(true);
    window.addEventListener('online', online);
    window.addEventListener('offline', offlineHandler);
    return () => { window.removeEventListener('online', online); window.removeEventListener('offline', offlineHandler); };
  }, []);

  useEffect(() => {
    const visualViewport = window.visualViewport;
    if (!visualViewport) return undefined;
    const update = () => setViewport({ height: visualViewport.height, top: visualViewport.offsetTop });
    visualViewport.addEventListener('resize', update);
    visualViewport.addEventListener('scroll', update);
    update();
    return () => {
      visualViewport.removeEventListener('resize', update);
      visualViewport.removeEventListener('scroll', update);
    };
  }, []);

  // Socket connection
  useEffect(() => {
    const token = authToken || localStorage.getItem('token');
    if (!token || !consultationId || loading || consultation?.id !== consultationId || loadError) return undefined;

    const socket = io(API_URL, {
      auth: { token },
      transports: ['websocket', 'polling'],
    });

    // watching: вкладку видно — сервер не шлёт уведомление о сообщении, которое человек и так видит
    // iPhone при блокировке экрана не шлёт visibilitychange (проверил em-phone) — appStateChange приходит первым всегда
    let appActive = true;
    const join = () => socket.emit('join-chat', { consultationId, watching: !document.hidden && appActive });
    socket.on('connect', join);
    const seen = () => { if (socket.connected) join(); };
    document.addEventListener('visibilitychange', seen);
    const appState = window.Capacitor?.Plugins?.App?.addListener?.('appStateChange', ({ isActive }) => { appActive = isActive; seen(); });
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') setTimeout(() => socket.connect(), 250);
    });

    socket.on('message-received', (message) => {
      setMessages((prev) => {
        // собеседник написал впервые — в логотипе сходятся половины X
        if (firstReply(prev, message, userIdRef.current)) meetLogo();
        // Avoid duplicates
        return mergeChatMessages(prev, [message]);
      });
      // Человек видит сообщение на экране: запрос истории отмечает его прочитанным, и бот не пишет о нём в Telegram
      if (message.senderId !== userIdRef.current && document.visibilityState === 'visible') api.get(`/chat/${consultationId}/messages`, { params: { limit: 1 } }).catch(() => {});
    });

    socket.on('user-typing', ({ userName }) => {
      setTypingUser(userName);
    });

    socket.on('user-stop-typing', () => {
      setTypingUser(null);
    });

    socketRef.current = socket;

    return () => {
      document.removeEventListener('visibilitychange', seen);
      Promise.resolve(appState).then((h) => h?.remove?.()).catch(() => {});
      socket.disconnect();
    };
  }, [consultationId, authToken, consultation, loadError, loading]);

  useLayoutEffect(() => {
    if (prependScrollHeightRef.current === null || !messagesScrollRef.current) return;
    messagesScrollRef.current.scrollTop += messagesScrollRef.current.scrollHeight - prependScrollHeightRef.current;
    prependScrollHeightRef.current = null;
  }, [messages]);

  // Auto-scroll on initial/realtime messages, but never after prepending history.
  useEffect(() => {
    if (skipNextAutoScrollRef.current) { skipNextAutoScrollRef.current = false; return; }
    scrollToBottom();
  }, [messages, scrollToBottom]);

  const loadEarlier = async () => {
    if (!hasMore || !nextCursor || earlierLoading) return;
    setEarlierLoading(true);
    setEarlierError(false);
    skipNextAutoScrollRef.current = true;
    prependScrollHeightRef.current = messagesScrollRef.current?.scrollHeight ?? null;
    try {
      const response = await api.get(`/chat/${consultationId}/messages`, { params: { cursor: nextCursor } });
      const page = normalizeMessagePage(response.data);
      setMessages((current) => mergeChatMessages(page.messages, current));
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } catch (_) {
      prependScrollHeightRef.current = null;
      skipNextAutoScrollRef.current = false;
      setEarlierError(true);
    } finally { setEarlierLoading(false); }
  };

  const handleSend = async () => {
    const text = newMessage.trim();
    if (!text || sending) return;

    setSending(true);
    const pending = pendingMessageRef.current?.text === text
      ? pendingMessageRef.current
      : { text, clientMessageId: createClientMessageId() };
    pendingMessageRef.current = pending;

    // Clear typing indicator
    if (socketRef.current) {
      socketRef.current.emit('stop-typing', { consultationId });
    }

    try {
      const message = await sendChatMessage({
        socket: socketRef.current,
        api,
        consultationId,
        text,
        clientMessageId: pending.clientMessageId,
      });
      setMessages((prev) => mergeChatMessages(prev, [message]));
      pendingMessageRef.current = null;
      setNewMessage((current) => (current.trim() === text ? '' : current));
    } catch (err) {
      console.error('Error sending message:', err);
      toast.error(t('chat.sendError'));
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleTyping = () => {
    if (socketRef.current?.connected) {
      socketRef.current.emit('typing', { consultationId });
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        socketRef.current?.emit('stop-typing', { consultationId });
      }, 2000);
    }
  };

  const getPartnerName = () => {
    if (!consultation) return t('chat.partnerFallback');
    if (user?.role === 'client') {
      return consultation.lawyer?.name || t('chat.lawyerFallback');
    }
    return consultation.client?.name || t('chat.clientFallback');
  };

  // Two-letter initials from the partner's name (design: "АК")
  const getInitials = (name) => {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return parts[0].slice(0, 2).toUpperCase();
  };

  if (loading) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          height: '100dvh',
          bgcolor: 'var(--canvas)',
        }}
      >
        <CircularProgress aria-label={t('chat.loading')} sx={{ color: 'var(--accent)' }} />
      </Box>
    );
  }

  if (loadError) {
    return (
      <Box sx={{ minHeight: '100dvh', bgcolor: 'var(--canvas)', px: 2, py: 3 }}>
        <IconButton aria-label={t('chat.back')} onClick={goBack}><ArrowBackOutlined /></IconButton>
        <ErrorState error={loadError} title={t('chat.loadError')} subtitle={t('chat.loadErrorHint')} onRetry={loadData} />
      </Box>
    );
  }

  const partnerName = getPartnerName();
  const partnerId = user?.role === 'client' ? (consultation?.lawyer?.id || consultation?.lawyerId) : (consultation?.client?.id || consultation?.clientId);
  const blocked = Boolean(partnerId) && blockedIds.includes(partnerId);
  const fromPartner = (msg) => !(msg.senderId === user?.id || msg.sender?.id === user?.id);
  const visible = blocked ? messages.filter((msg) => !fromPartner(msg)) : messages;
  const setBlock = (on) => {
    if (!partnerId || (on && !window.confirm(t('report.blockAsk', { name: partnerName })))) return;
    const list = on ? [...new Set([...readBlocked(), partnerId])] : readBlocked().filter((id) => id !== partnerId);
    localStorage.setItem(BLOCKED_KEY, JSON.stringify(list));
    setBlockedIds(list);
    api.put('/users/settings', { blockedUsers: list }).catch(() => {});
    if (on) api.post('/support', { subject: 'Блокировка собеседника', message: `Консультация ${consultationId}: ${user?.role === 'client' ? 'клиент' : 'юрист'} ${user?.id} заблокировал ${partnerName} (${partnerId}).` }).catch(() => {});
  };
  // В жалобу — последние сообщения собеседника: админ видит, о чём речь, не открывая переписку
  const reportContext = `Консультация ${consultationId}, собеседник ${partnerName} (${partnerId || '—'}).\n`
    + messages.filter(fromPartner).slice(-10).map((msg) => `[${msg.createdAt}] ${msg.text}`).join('\n');
  // Завершённая/отменённая консультация — чат только для чтения (история переписки)
  const isReadOnly = !isConsultationWritable(consultation);
  const locale = localeForLanguage(language);

  return (
    <div ref={messagesScrollRef} className="duo" style={{ top: viewport.top, height: viewport.height }}>
      {/* лента идёт под стеклянными кнопками и полем, как в чате с ИИ */}
      <header className="duo-top">
        <button type="button" className="aip-round" data-close aria-label={t('chat.back')} onClick={goBack}><ArrowBackOutlined /></button>
        <div className="duo-who">
          {/* роль цветом и формой, как в знаке: юрист — бронзовый восьмиугольник, клиент — графитовый квадрат */}
          <i className={user?.role === 'lawyer' ? 'role-client' : 'role-lawyer knot-frame'} aria-hidden="true">{getInitials(partnerName)}</i>
          <span><b>{partnerName}</b>{typingUser && <small role="status">{t('chat.typing')}</small>}</span>
        </div>
        {/* Документы по делу — общая папка юриста и клиента */}
        <button type="button" className="aip-round" aria-label={t('caseDocs.title')} title={t('caseDocs.title')} onClick={() => setDocsOpen(true)}><FolderOpenOutlined /></button>
        <button type="button" className="aip-round" aria-label={t('report.actions')} title={t('report.actions')} aria-haspopup="menu" onClick={(e) => setMenuAt(e.currentTarget)}><MoreVertOutlined /></button>
        <Menu anchorEl={menuAt} open={Boolean(menuAt)} onClose={() => setMenuAt(null)}>
          <MenuItem onClick={() => { setMenuAt(null); setReporting(true); }}>{t('report.chat')}</MenuItem>
          <MenuItem onClick={() => { setMenuAt(null); setBlock(!blocked); }}>{t(blocked ? 'report.unblock' : 'report.block')}</MenuItem>
        </Menu>
        {offline && <p role="status">{t('chat.offline')}</p>}
      </header>

      <ReportDialog open={reporting} onClose={() => setReporting(false)} subject="Жалоба на переписку с юристом" context={reportContext} />

      <CaseDocuments
        consultationId={consultationId}
        open={docsOpen}
        onClose={() => setDocsOpen(false)}
        currentUserId={user?.id}
        readOnly={isReadOnly}
      />

      {/* Messages */}
      <div className="duo-lines" role="log" aria-live="polite" aria-relevant="additions" aria-label={t('chat.messagesLabel')}>
          {(hasMore || earlierError) && <Box sx={{ alignSelf: 'center', textAlign: 'center' }}>
            <Button size="small" onClick={loadEarlier} disabled={earlierLoading}>{earlierLoading ? t('chat.loadingEarlier') : earlierError ? t('chat.retryEarlier') : t('chat.loadEarlier')}</Button>
            {earlierError && <Typography role="alert" sx={{ color: '#B07070', fontSize: 12 }}>{t('chat.loadEarlierError')}</Typography>}
          </Box>}
          {visible.length === 0 ? (
            <div className="duo-empty"><h2>{t('chat.startTitle')}</h2><p>{t('chat.startSub')}</p></div>
          ) : (
            visible.map((msg, i) => {
              const isOwn = msg.senderId === user?.id || msg.sender?.id === user?.id;
              const next = visible[i + 1]; // время одно на подряд идущие сообщения, а не под каждым
              const last = !next || next.senderId !== msg.senderId || new Date(next.createdAt) - new Date(msg.createdAt) > 300000;
              return (
                <div key={msg.id} className={isOwn ? 'duo-line mine' : 'duo-line'}>
                  <p>{msg.text}</p>
                  {last && <time dateTime={msg.createdAt}>{new Date(msg.createdAt).toLocaleString(locale, { ...(new Date(msg.createdAt).toDateString() === new Date().toDateString() ? {} : { day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' })}</time>}
                </div>
              );
            })
          )}
          <div ref={messagesEndRef} />
      </div>

      {!isReadOnly && !blocked && user?.role === 'lawyer' && <QuickReplies userId={user.id} draft={newMessage} onPick={(reply) => setNewMessage((cur) => (cur.trim() ? `${cur.trimEnd()} ${reply}` : reply))} />}
      {blocked ? <p role="status" className="duo-do duo-closed">{t('report.blocked')} <Button size="small" onClick={() => setBlock(false)}>{t('report.unblock')}</Button></p> : isReadOnly ? <p role="status" className="duo-do duo-closed">{t('chat.readOnly')}</p> : (
        <div className="duo-do">
          <TextField
            fullWidth
            multiline
            maxRows={4}
            value={newMessage}
            disabled={offline}
            onChange={(e) => {
              setNewMessage(e.target.value);
              handleTyping();
            }}
            onKeyDown={handleKeyDown}
            onFocus={() => requestAnimationFrame(scrollToBottom)}
            placeholder={t('chat.messagePlaceholder')}
            inputProps={{ 'aria-label': t('chat.messagePlaceholder') }}
            variant="standard"
            InputProps={{ disableUnderline: true }}
            sx={{
              '& .MuiInputBase-root': { color: 'var(--text)', fontSize: 16, p: 0 },
              '& textarea::placeholder': { color: 'var(--text3)', opacity: 1 },
            }}
          />
          <button type="button" className="duo-send" aria-label={t('chat.send')} onClick={handleSend} disabled={!newMessage.trim() || sending || offline}>{sending ? <CircularProgress size={18} color="inherit" /> : <SendOutlined />}</button>
        </div>
      )}
    </div>
  );
};

export default ChatPage;
