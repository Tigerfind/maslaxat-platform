import { useDispatch } from 'react-redux';
import { toast } from 'react-toastify';
import api from '../services/api';
import { logout } from '../store/slices/authSlice';
import { useTranslation } from '../i18n';
import { takePhoneTokens } from '../utils/phone';

const RETRY_MS = 15000;

/** «Выйти»: здесь — сразу, на сервере — следом. Не ответил сервер — говорим об этом и повторяем, пока открыта страница. */
export default function useSignOut() {
  const dispatch = useDispatch();
  const { t } = useTranslation();
  return () => {
    const token = localStorage.getItem('token');
    const devices = takePhoneTokens();
    dispatch(logout()); // до ответа сервера: замок приложения уже снят, данные на экране оставлять нельзя
    if (!token) return;
    const send = () => api.post('/auth/logout', { devices }, { headers: { Authorization: `Bearer ${token}` } });
    const retry = () => setTimeout(() => send().catch(retry), RETRY_MS);
    send().catch(() => { toast.warn(t('settings.signOutLater'), { autoClose: 10000 }); retry(); });
  };
}
