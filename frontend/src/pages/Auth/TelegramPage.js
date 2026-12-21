import { useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import { loginSuccess } from '../../store/slices/authSlice';
import { initData, telegramReady } from '../../utils/telegram';
import { notificationTarget } from '../../utils/notificationTarget';
import LoadingSpinner from '../../components/UI/LoadingSpinner';

// Куда можно попасть по кнопке бота: только свои страницы кабинета
const SAFE = /^\/(documents|settings|ai-chat|lawyer\/matters|lawyer\/deadlines|cases\/[0-9a-f-]{36}(?:#documents)?|consultations\/chat\/[0-9a-f-]{36})$/;

/** Первая страница мини-приложения: узнаёт человека по Telegram и ведёт в кабинет или к уведомлению, из которого он пришёл. */
const TelegramPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const auth = useSelector((state) => state.auth);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const open = async () => {
      await telegramReady();
      let role = auth.isAuthenticated ? auth.role : null;
      if (initData()) {
        // Не узнали или нет связи — остаётся прежний вход, а без него откроется страница входа
        const { data } = await api.post('/auth/telegram', { initData: initData() }).catch(() => ({ data: {} }));
        if (data.twoFactorRequired) return navigate('/login', { replace: true, state: { twoFactor: { tempToken: data.tempToken, email: '' } } });
        if (data.token) { dispatch(loginSuccess({ user: data.user, token: data.token, role: data.role })); role = data.role; }
      }
      if (!role) return navigate(query.get('role') === 'lawyer' ? '/login?role=lawyer' : '/login', { replace: true });
      // Вопрос, написанный боту: открываем elex сразу с ним, второй раз набирать не нужно
      const ask = query.get('ask');
      if (ask) {
        const { data } = await api.get(`/telegram/ask/${encodeURIComponent(ask)}`).catch(() => ({ data: {} }));
        return navigate('/ai-chat', { replace: true, state: data.text ? { autoSend: data.text } : undefined });
      }
      const id = query.get('n');
      const { data } = id ? await api.get('/notifications').catch(() => ({ data: {} })) : { data: {} };
      const notification = data.notifications?.find((n) => n.id === id);
      const [path, options] = notification ? notificationTarget(notification, role) : [];
      if (notification && !notification.isRead) api.patch(`/notifications/${id}/read`).catch(() => {});
      const to = query.get('open') === 'settings' ? '/settings' : query.get('to');
      return navigate(path || (SAFE.test(to || '') ? to : '/start'), { ...options, replace: true });
    };
    open();
  }, [auth, dispatch, navigate, query]);

  return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--canvas)' }}><LoadingSpinner /></div>;
};

export default TelegramPage;
