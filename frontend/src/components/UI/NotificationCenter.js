import React, { useState, useEffect, useRef } from 'react';
import Icon from './Icon';
import SwipeRow from './SwipeRow';
import {
  IconButton,
  Badge,
  ClickAwayListener,
  Popper,
  Fade,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import io from 'socket.io-client';
import { toast } from 'react-toastify';
import api from '../../services/api';
import matterService from '../../services/matterService';
import { useTranslation } from '../../i18n';
import { serverText } from '../../utils/uzLatin';
import { tellNews } from '../../utils/news';

// socket.io на корне хоста; VITE_API_URL в проде содержит /api — срезаем.
const API_URL = (import.meta.env.VITE_API_URL || `${window.location.origin}/api`).replace(/\/api\/?$/, '');

const NotificationCenter = ({ sx = {} }) => {
  const navigate = useNavigate();
  const { t, language } = useTranslation();
  const authToken = useSelector((s) => s.auth.token);
  const role = useSelector((s) => s.auth.role);
  const anchorRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    fetchNotifications();
    // Опрос оставляем как fallback (реже — realtime приходит через socket)
    const interval = setInterval(fetchNotifications, 60000);
    return () => clearInterval(interval);
  }, []);

  // Realtime-пуш: мгновенно добавляем новое уведомление без ожидания опроса.
  // Пересоздаём сокет при смене токена (логин/логаут) — иначе realtime «залипал».
  useEffect(() => {
    const token = authToken || localStorage.getItem('token');
    if (!token) return undefined;
    const socket = io(API_URL, { auth: { token }, transports: ['websocket', 'polling'] });

    socket.on('notification:new', (notif) => {
      if (!notif || !notif.id) return;
      tellNews(notif); // открытая страница и меню обновляются сами
      setNotifications((prev) => {
        if (prev.some((n) => n.id === notif.id)) return prev;
        return [notif, ...prev].slice(0, 20);
      });
      setUnreadCount((c) => c + 1);
      if (notif.title) {
        toast.info(notif.title, { autoClose: 5000 });
      }
    });
    socket.on('presence:update', (presence) => {
      if (!presence?.userId) return;
      window.dispatchEvent(new CustomEvent('maslaxat:presence', { detail: presence }));
    });
    socket.on('disconnect', (reason) => {
      if (reason === 'io server disconnect') setTimeout(() => socket.connect(), 250);
    });

    return () => { socket.disconnect(); };
  }, [authToken]);

  const fetchNotifications = async () => {
    try {
      const res = await api.get('/notifications?limit=20');
      const data = res.data;
      const items = data.notifications || data || [];
      setNotifications(Array.isArray(items) ? items : []);
      const unread = Array.isArray(items) ? items.filter(n => !n.isRead).length : 0;
      setUnreadCount(data.unreadCount ?? unread);
    } catch (err) {
      // Silently fail — notifications are non-critical
    }
  };

  const handleToggle = () => {
    setOpen((prev) => !prev);
    if (!open) fetchNotifications();
  };

  const handleClose = () => setOpen(false);

  // «План видел»: клиент отмечает прямо под уведомлением об отчёте, юрист получает ответ
  const seePlan = async (notif) => {
    setPaying(notif.id);
    try {
      const { seenAt } = await matterService.planSeen(notif.id);
      setNotifications((list) => list.map((n) => (n.id === notif.id ? { ...n, isRead: true, metadata: { ...n.metadata, planSeenAt: seenAt } } : n)));
      if (!notif.isRead) handleMarkRead(notif.id);
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setPaying(null); }
  };
  // «Не смогу в этот день»: ответ по одной встрече из плана, перенос остаётся за юристом
  const cantCome = async (notif, item) => {
    setPaying(notif.id);
    try {
      await matterService.planCant(notif.id, item.consultationId);
      setNotifications((list) => list.map((n) => (n.id === notif.id ? { ...n, metadata: { ...n.metadata, plan: { ...n.metadata.plan, items: n.metadata.plan.items.map((i) => (i.consultationId === item.consultationId ? { ...i, cant: true } : i)) } } } : n)));
      toast.success(t('notif.cantSent'));
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setPaying(null); }
  };
  const shortDay = (value) => new Date(value).toLocaleDateString(language === 'en' ? 'en-US' : 'ru-RU', { day: 'numeric', month: 'short' });

  const [paying, setPaying] = useState(null);
  // Оплата прямо из уведомления: тот же вызов, что кнопка на странице счёта
  const payFrom = async (notif) => {
    setPaying(notif.id);
    try {
      const result = await matterService.invoiceAct(notif.metadata.invoiceId, 'pay');
      if (result.checkoutUrl) { window.location.assign(result.checkoutUrl); return; }
      if (!notif.isRead) handleMarkRead(notif.id);
      toast.success(t('notif.paid'));
      setNotifications((list) => list.map((n) => (n.metadata?.invoiceId === notif.metadata.invoiceId ? { ...n, metadata: { ...n.metadata, pay: 0 } } : n)));
    } catch (err) {
      // Счёт уже оплачен или оспорен: показываем сам счёт, там видно, что с ним
      toast.info(err.response?.data?.error || t('common.error'));
      openNotification(notif);
    } finally { setPaying(null); }
  };

  const openNotification = (notif) => {
    if (!notif.isRead) handleMarkRead(notif.id);
    handleClose();
    const metadata = notif.metadata || {};
    if (notif.type === 'verification_request') { navigate('/admin/lawyers'); return; }
    if (notif.type === 'withdrawal') { navigate('/lawyer/analytics'); return; }
    if (notif.type === 'support_reply') { navigate('/help'); return; }
    if (notif.type === 'support_ticket') { navigate('/admin/support'); return; }
    if (notif.type === 'verification') { navigate('/lawyer/profile/edit'); return; }
    if (notif.type === 'case_document' && metadata.consultationId) {
      navigate(`/consultations/chat/${metadata.consultationId}`);
      return;
    }
    if (notif.type === 'call_transcript') { navigate(`/consultations/${metadata.consultationId}/transcript`); return; }
    if (notif.type === 'case_analyzed') { navigate(`/cases/${metadata.caseId}`); return; }
    if (notif.type === 'invoice') { navigate(`/invoices/${metadata.invoiceId}`); return; }
    if (notif.type === 'sheet_request') { navigate('/draft'); return; }
    if (notif.type === 'client_report') { navigate('/documents'); return; }
    if (notif.type === 'client_report_sent' || notif.type === 'client_report_preview') { navigate('/lawyer/clients'); return; }
    if (notif.type === 'client_cant') { navigate('/lawyer/consultations'); return; }
    if (notif.type === 'client_plan_seen') { navigate(`/lawyer/clients/${metadata.clientId}?month=${metadata.month}`); return; }
    if (notif.type === 'sheet_filled') { navigate('/lawyer/templates'); return; }
    if (notif.type.startsWith('matter_')) {
      const clientPath = metadata.caseId ? `/cases/${metadata.caseId}` : '/payments';
      // клиент просит вести дело: форма условий сразу с ним
      if (role === 'lawyer') navigate('/lawyer/matters', { state: { consultationId: metadata.consultationId } });
      else navigate(clientPath);
      return;
    }
    if (notif.type === 'case_deadline') {
      navigate(metadata.clientCaseId ? `/cases/${metadata.clientCaseId}` : '/deadlines');
      return;
    }
    if (metadata.consultationId) {
      navigate(metadata.missedCall ? `/consultations/video/${metadata.consultationId}` : '/consultations');
    }
  };

  const handleMarkRead = async (id) => {
    try {
      await api.patch(`/notifications/${id}/read`);
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, isRead: true } : n));
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (err) {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      setNotifications(prev => prev.map(n => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      // ignore
    }
  };

  const formatTimeAgo = (dateStr) => {
    const date = new Date(dateStr);
    const now = new Date();
    const diff = Math.floor((now - date) / 1000);
    if (diff < 60) return t('notif.justNow');
    if (diff < 3600) return `${Math.floor(diff / 60)} ${t('notif.minAgo')}`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} ${t('notif.hourAgo')}`;
    if (diff < 604800) return `${Math.floor(diff / 86400)} ${t('notif.dayAgo')}`;
    return date.toLocaleDateString('ru-RU');
  };

  return (
    <>
      <IconButton
        ref={anchorRef}
        onClick={handleToggle}
        aria-label={t('notif.title')}
        aria-expanded={open}
        aria-controls={open ? 'notification-panel' : undefined}
        sx={{
          backgroundColor: 'var(--card-glass)',
          border: '1px solid var(--border)',
          borderRadius: '8px',
          color: 'var(--text2)',
          '&:hover': { backgroundColor: 'var(--nav-hover)', borderColor: 'var(--accent)', color: 'var(--accent-dark)' },
          ...sx,
        }}
      >
        <Badge
          badgeContent={unreadCount}
          sx={{
            '& .MuiBadge-badge': {
              backgroundColor: 'var(--accent)',
              color: 'var(--on-accent, #fff)',
              fontSize: '0.65rem',
            },
          }}
        >
          <Icon name="bell" size={unreadCount > 0 ? 20 : 19} />
        </Badge>
      </IconButton>

      <Popper
        open={open}
        anchorEl={anchorRef.current}
        placement="bottom-end"
        transition
        style={{ zIndex: 1300 }}
        modifiers={[
          { name: 'flip', enabled: true },
          { name: 'preventOverflow', options: { padding: 8, altAxis: true } },
        ]}
      >
        {({ TransitionProps }) => (
          <Fade {...TransitionProps} timeout={200}>
            <div
              id="notification-panel"
              role="region"
              aria-label={t('notif.title')}
              className="notif-panel"
              style={{
                marginTop: 8,
                width: 'min(380px, calc(100vw - env(safe-area-inset-left) - env(safe-area-inset-right) - 16px))',
                maxHeight: 'min(480px, calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 80px))',
              }}
            >
              <ClickAwayListener onClickAway={handleClose}>
                <div>
                  <div className="notif-head">
                    <span>{t('notif.title')}</span>
                    {unreadCount > 0 && <button type="button" className="notif-all" onClick={handleMarkAllRead}>{t('notif.markAll')}</button>}
                  </div>
                  <div className="notif-list" style={{ maxHeight: 'min(420px, calc(100dvh - env(safe-area-inset-top) - env(safe-area-inset-bottom) - 140px))' }}>
                    {notifications.length === 0 ? <p className="notif-empty">{t('notif.empty')}</p> : (
                      <div className="notif-rows">
                        {notifications.map((notif) => (
                          <React.Fragment key={notif.id}>
                            <SwipeRow stays off={notif.isRead} label={t('swipe.read')} onSwipe={() => handleMarkRead(notif.id)}>
                            <button type="button" className={`notif-item${notif.isRead ? '' : ' unread'}`} onClick={() => openNotification(notif)}>
                              <span className="notif-title">{serverText(notif.title)}</span>
                              {notif.message && <span className="notif-text">{serverText(notif.message)}</span>}
                              <span className="notif-when">{formatTimeAgo(notif.createdAt)}</span>
                            </button>
                            </SwipeRow>
                            {role === 'client' && notif.type === 'invoice' && notif.metadata?.pay > 0 && (
                              <div className="notif-extra">
                                <button type="button" className="console-btn primary" disabled={paying === notif.id} onClick={() => payFrom(notif)} style={{ minHeight: 40, fontSize: 13 }}>
                                  {t('notif.pay', { sum: Number(notif.metadata.pay).toLocaleString('ru-RU') })}
                                </button>
                              </div>
                            )}
                            {role === 'client' && notif.type === 'client_report' && notif.metadata?.plan && (
                              <div className="notif-extra">
                                <small>{t('notif.planAhead')}</small>
                                <ul>
                                  {notif.metadata.plan.items.map((item) => (
                                    <li key={item.title + item.at}>
                                      <b>{shortDay(item.at)}</b><span>{item.title}</span>
                                      {item.consultationId && (item.cant
                                        ? <small>{t('notif.cantDone')}</small>
                                        : <button type="button" className="notif-link" disabled={paying === notif.id} onClick={() => cantCome(notif, item)}>{t('notif.cant')}</button>)}
                                    </li>
                                  ))}
                                </ul>
                                {notif.metadata.planSeenAt
                                  ? <small style={{ display: 'block', marginTop: 6 }}>{t('notif.planSeen', { date: shortDay(notif.metadata.planSeenAt) })}</small>
                                  : <button type="button" className="console-btn" disabled={paying === notif.id} onClick={() => seePlan(notif)} style={{ minHeight: 40, fontSize: 13, marginTop: 8, marginRight: 8 }}>{t('notif.planOk')}</button>}
                                {notif.metadata.chatId && <button type="button" className="notif-link" style={{ marginTop: 8 }} onClick={() => { handleClose(); navigate(`/consultations/chat/${notif.metadata.chatId}`, { state: { draft: t('notif.planDraft', { month: new Date(`${notif.metadata.plan.month}-15`).toLocaleDateString(language === 'en' ? 'en-US' : 'ru-RU', { month: 'long' }) }) } }); }}>{t('notif.planAsk')}</button>}
                              </div>
                            )}
                          </React.Fragment>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </ClickAwayListener>
            </div>
          </Fade>
        )}
      </Popper>
    </>
  );
};

export default NotificationCenter;
