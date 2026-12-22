import { rememberPath } from '../utils/returnPath';
import axios from 'axios';
import { AI_REQUEST, mayAskAi } from '../utils/aiConsent';
import { uiLang } from '../utils/uzLatin';

export const AI_DECLINED = 'ai-consent-declined';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const API_ORIGIN = new URL(API_BASE_URL, window.location.origin).origin;

function normalizeAssetUrls(value, depth = 0) {
  if (!value || depth > 8) return value;
  if (Array.isArray(value)) {
    value.forEach((item) => normalizeAssetUrls(item, depth + 1));
    return value;
  }
  if (typeof value !== 'object' || value instanceof Blob) return value;
  Object.entries(value).forEach(([key, item]) => {
    if ((key === 'avatar' || key === 'photo') && typeof item === 'string' && item.startsWith('/uploads/')) {
      value[key] = `${API_ORIGIN}${item}`;
    } else {
      normalizeAssetUrls(item, depth + 1);
    }
  });
  return value;
}

// Create axios instance
const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor for adding auth token
api.interceptors.request.use(
  async (config) => {
    config.headers['X-UI-Lang'] = uiLang(); // ошибки и ответы сервера — на языке экрана
    // К ИИ — только с согласия человека; сам вопрос задан при входе (<AiConsentGate />)
    if (config.method === 'post' && AI_REQUEST.test(config.url || '') && !(await mayAskAi(api))) {
      window.dispatchEvent(new Event('ai-consent:off'));
      throw new axios.CanceledError(AI_DECLINED);
    }
    const token = localStorage.getItem('token');
    // свой заголовок у запроса — выход из прежнего входа: новый токен подставлять нельзя, закрыли бы новый вход
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor for error handling
const AUTH_ENDPOINT = /\/auth\/(login|logout|register|forgot-password|reset-password|verify-email|google$|apple$|telegram$)/;
const AUTH_PAGE = /\/(login|register|forgot-password|reset-password|verify-email)/;

api.interceptors.response.use(
  (response) => {
    normalizeAssetUrls(response.data);
    return response;
  },
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url || '';

    // Истёкшая/битая сессия: чистим ВСЕ ключи авторизации и уводим на вход.
    // Но НЕ на самих auth-запросах (неверный пароль ≠ разлогин) и не зациклим редирект.
    // Опоздавший ответ на прежний токен (сменили пароль, включили двухэтапный вход) новый вход не трогает
    const current = localStorage.getItem('token');
    const sent = error.config?.headers?.Authorization;
    const stale = current && sent && sent !== `Bearer ${current}`;
    if (status === 401 && !stale && !AUTH_ENDPOINT.test(url)) {
      localStorage.removeItem('token');
      localStorage.removeItem('role');
      localStorage.removeItem('user');
      if (!AUTH_PAGE.test(window.location.pathname)) {
        rememberPath();
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
