import React, { useCallback, useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useTranslation } from '../../i18n';
import Logo from '../Brand/Logo';
import { logout } from '../../store/slices/authSlice';
import { isNative } from '../../utils/native';
import { buzz } from '../../utils/haptics';
import './applock.css';

const KEY = 'app-lock';
const AWAY = 60 * 1000; // ушли из приложения больше чем на минуту — при возвращении снова спросить
const look = () => window.Capacitor?.Plugins?.AppLook;

export const lockOn = () => localStorage.getItem(KEY) === '1';
export const setLock = (on) => (on ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY));
/** Чем телефон подтвердит владельца: face, touch, device, none (на сайте — none) */
export const lockKind = async () => (isNative() ? (await look()?.lockKind?.().catch(() => null))?.kind || 'none' : 'none');
export const unlockNow = async (reason) => Boolean((await look()?.unlock?.({ reason }).catch(() => null))?.ok);

/** Приложение закрыто, пока телефон не узнал владельца: при запуске и после минуты в фоне. Включается в настройках. */
export default function AppLock() {
  const { t } = useTranslation();
  const dispatch = useDispatch();
  const [locked, setLocked] = useState(() => isNative() && lockOn());
  const open = useCallback(async () => {
    if (await unlockNow(t('lock.reason'))) { buzz('success'); setLocked(false); }
  }, [t]);
  useEffect(() => { if (locked) open(); }, [locked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const app = window.Capacitor?.Plugins?.App;
    if (!isNative() || !app) return undefined;
    let left = 0;
    const handle = app.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) left = Date.now();
      else if (lockOn() && left && Date.now() - left > AWAY) setLocked(true);
    });
    return () => { Promise.resolve(handle).then((h) => h?.remove?.()); };
  }, []);
  if (!locked) return null;
  return (
    <div className="app-lock" role="dialog" aria-modal="true" aria-label={t('lock.title')}>
      <div className="app-lock-mark"><Logo markOnly height={96} /></div>
      <p>{t('lock.title')}</p>
      <button type="button" onClick={open}>{t('lock.open')}</button>
      <button type="button" className="app-lock-out" onClick={() => { setLock(false); dispatch(logout()); setLocked(false); }}>{t('lock.out')}</button>
    </div>
  );
}
