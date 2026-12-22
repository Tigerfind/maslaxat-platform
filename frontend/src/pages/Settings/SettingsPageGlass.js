import React, { useState, useEffect } from 'react';
import { lockKind as findLockKind, lockOn, setLock, unlockNow } from '../../components/Plan/AppLock';
import './settings.css';
import { useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material';
import { NotificationsNoneOutlined, LockOutlined, LanguageOutlined, DarkModeOutlined, CheckOutlined, CloseOutlined, PhoneOutlined, DownloadOutlined, LogoutOutlined } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import { updateProfile } from '../../store/slices/authSlice';
import useSignOut from '../../hooks/useSignOut';
import pushService from '../../services/pushService';
import { isNative } from '../../utils/native';
import { isTelegram } from '../../utils/telegram';
import { linkTelegram, useSocialConfig } from '../../components/Auth/SocialLogin';
import TwoFactorSection from '../../components/Settings/TwoFactorSection';
import ZoomConnectionSection from '../../components/Settings/ZoomConnectionSection';
import LinkedInConnectionSection from '../../components/Settings/LinkedInConnectionSection';
import { useTranslation } from '../../i18n';
import GlassShell, { storedDark, themeKey } from '../../components/GlassKit/GlassShell';
import LanguageSwitcher from '../../components/LanguageSwitcher';
import api from '../../services/api';
import { MemoryList } from '../../components/AI/Memory';
import { useAiConsent } from '../../components/AiConsent/AiConsent';
import ConfirmDialog from '../../components/UI/ConfirmDialog';
import clientService from '../../services/clientService';
import { getInstallEnvironment, requestInstallPrompt } from '../../utils/pwaInstall';

/*
  ─────────────────────────────────────────────────────────────
  SETTINGS  (/settings)
  Ported 1:1 from ClaudeDesign → client/12_SETTINGS_light_stub.html.
  Sections: Уведомления · Приватность · Язык · Тема.
  Data wiring (kept from previous implementation):
   • appSettings (email/push, aiRetentionDays) ← сохраняются на СЕРВЕР (PUT /api/users/settings,
     GET при открытии — сервер источник истины), localStorage — лишь кэш для
     мгновенного применения и офлайна.
   • Тема toggle → same mechanism as GlassShell: localStorage 'theme'
     + document.documentElement[data-theme] so glass.css dark vars
     apply globally and stay in sync with the topbar toggle.
   • Язык → useTranslation().setLanguage (persists to 'language').
  Chrome (sidebar + topbar + dark toggle + lang + bell) = <GlassShell>.
  ─────────────────────────────────────────────────────────────
*/

const glassCard = {
  background: 'transparent',
  borderTop: '1px solid var(--border)',
  borderRadius: 0,
  padding: 24,
};

const sectionTitle = {
  fontSize: 14,
  fontWeight: 600,
  letterSpacing: 0,
  textTransform: 'none',
  color: 'var(--text)',
};

// ── Custom glass toggle (matches mockup <button><knob/></button>) ──
const Toggle = ({ on, onClick, label }) => (
  <button
    type="button"
    onClick={onClick}
    aria-pressed={on}
    aria-label={label}
    // кнопка 46×44 прозрачная (зона нажатия), видимая дорожка 46×26 внутри неё
    style={{ width: 46, height: 44, flexShrink: 0, border: 'none', cursor: 'pointer', padding: 0, background: 'none', display: 'flex', alignItems: 'center' }}
  >
    <span
      style={{
        width: 46, height: 26, boxSizing: 'border-box', borderRadius: 13, padding: 3,
        background: on ? 'var(--accent)' : 'var(--border-strong)',
        display: 'flex', alignItems: 'center', justifyContent: on ? 'flex-end' : 'flex-start',
        transition: 'background 0.22s',
      }}
    >
      <span style={{ width: 20, height: 20, borderRadius: '50%', background: '#FFFFFF', boxShadow: '0 1px 3px rgba(0,0,0,0.28)' }} />
    </span>
  </button>
);

// значок у заголовка раздела ничего не сообщал: раздел называет себя словами
/** Слева на широком экране — разделы, как в настройках Claude: клик прокручивает, текущий подсвечен. Список берётся из страницы: скрытые разделы (2FA у клиента, Zoom) в него не попадают */
const SettingsNav = ({ deps }) => {
  const { t } = useTranslation();
  const [items, setItems] = useState([]);
  const [at, setAt] = useState(0);
  const lock = React.useRef(0); // после клика подсветка держится на выбранном, даже если последний раздел не доехал до верха
  useEffect(() => {
    let io;
    const id = setTimeout(() => {
      const els = [...document.querySelectorAll('.set-sec')].filter((e) => e.offsetHeight > 0 && e.dataset.nav);
      setItems(els);
      io = new IntersectionObserver((es) => { const v = es.filter((e) => e.isIntersecting).map((e) => els.indexOf(e.target)); if (v.length && Date.now() > lock.current) setAt(Math.min(...v)); }, { rootMargin: '-20% 0px -60% 0px' });
      els.forEach((e) => io.observe(e));
    }, 50);
    return () => { clearTimeout(id); io?.disconnect(); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  if (items.length < 3) return null;
  return (
    <nav className="set-nav" aria-label={t('settings.title')}>
      {items.map((el, i) => <button key={el.dataset.nav} type="button" aria-current={i === at || undefined} onClick={() => { setAt(i); lock.current = Date.now() + 1200; el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{el.dataset.nav}</button>)}
    </nav>
  );
};

const Section = ({ title, subtitle, children }) => (
  <div style={glassCard} className="set-sec" data-nav={title}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
      <div>
        <div style={sectionTitle}>{title}</div>
        {subtitle && (
          <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 3, textTransform: 'none', letterSpacing: 0 }}>
            {subtitle}
          </div>
        )}
      </div>
    </div>
    {children}
  </div>
);

const Row = ({ label, description, control, last }) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 16,
      padding: '14px 0',
      borderBottom: last ? 'none' : '1px solid var(--border)',
    }}
  >
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--text)' }}>{label}</div>
      {description && (
        <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 3 }}>{description}</div>
      )}
    </div>
    {control}
  </div>
);

const pillButton = { minHeight: 44, padding: '8px 14px', border: '1px solid var(--accent)', borderRadius: 10, background: 'transparent', color: 'var(--text)', fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 };

/** Telegram: подключить через бота, выбрать, о чём писать, отключить. */
export const TelegramRows = ({ settings, onToggle }) => {
  const dispatch = useDispatch();
  const { role, user } = useSelector((s) => s.auth);
  const { t } = useTranslation();
  const telegram = useSocialConfig()?.telegram;
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const linked = Boolean(user?.telegramId);
  const blocked = linked && Boolean(user.telegramBlockedAt);
  const shown = Boolean(telegram?.enabled && role !== 'admin' && (linked || !isNative()));

  // Привязка и разблокировка происходят в Telegram: узнаём о них, когда человек вернулся на страницу
  useEffect(() => {
    if (!shown) return undefined;
    const refresh = () => {
      if (document.visibilityState === 'visible') api.get('/auth/me').then(({ data }) => { if (data.user) dispatch(updateProfile(data.user)); }).catch(() => {});
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.removeEventListener('focus', refresh); document.removeEventListener('visibilitychange', refresh); };
  }, [shown, dispatch]);
  useEffect(() => { if (linked && waiting) { setWaiting(false); toast.success(t('settings.telegramLinked')); } }, [linked, waiting, t]);

  const run = async (action) => {
    setBusy(true);
    try { await action(); } catch (error) { toast.error(error.response?.data?.error || t('common.error')); } finally { setBusy(false); }
  };
  const connect = () => {
    // Внутри Telegram и так известно, кто это: бот не нужен
    if (isTelegram()) return run(async () => { const next = await linkTelegram(telegram); if (next) { dispatch(updateProfile(next)); toast.success(t('settings.telegramLinked')); } });
    const tab = window.open('', '_blank'); // открываем по самому нажатию, иначе браузер закроет окно как рекламу
    return run(async () => {
      try {
        const { data } = await api.post('/telegram/link');
        if (tab) { tab.opener = null; tab.location = data.url; } else window.location.assign(data.url);
        setWaiting(true);
      } catch (error) { tab?.close(); throw error; }
    });
  };
  const disconnect = () => run(async () => {
    dispatch(updateProfile((await api.delete('/auth/telegram/link')).data.user));
    toast.success(t('settings.telegramOff'));
  });

  if (!shown) return null;
  if (!linked) {
    return (
      <Row
        label={t('settings.telegramNotif')} description={t(waiting ? 'settings.telegramWaiting' : 'settings.telegramLinkDesc')}
        control={<button type="button" onClick={connect} disabled={busy} style={pillButton}>{t('settings.telegramLink')}</button>}
      />
    );
  }
  return (
    <>
      <Row
        label={t('settings.telegramNotif')} description={t(blocked ? 'settings.telegramBlocked' : 'settings.telegramNotifDesc')}
        control={blocked && telegram.botUsername
          ? <a href={`https://t.me/${telegram.botUsername}?start=on`} target="_blank" rel="noreferrer" style={{ ...pillButton, display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>{t('settings.telegramOpenBot')}</a>
          : <Toggle label={t('settings.telegramNotif')} on={settings.telegramNotifications} onClick={() => onToggle('telegramNotifications')} />}
      />
      {!blocked && settings.telegramNotifications && ['telegramMessages', 'telegramMeetings', 'telegramPayments', 'telegramCases'].map((key) => (
        <div key={key} style={{ paddingLeft: 16 }}>
          <Row label={t(`settings.${key}`)} description={key === 'telegramMessages' ? t('settings.telegramMessagesDesc') : undefined} control={<Toggle label={t(`settings.${key}`)} on={settings[key]} onClick={() => onToggle(key)} />} />
        </div>
      ))}
      <Row
        label={t('settings.telegramUnlink')} description={t('settings.telegramUnlinkDesc')}
        control={<button type="button" onClick={disconnect} disabled={busy} style={pillButton}>{t('settings.telegramUnlinkBtn')}</button>}
      />
    </>
  );
};

const SettingsPageGlass = () => {
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const signOut = useSignOut();
  const { role, user } = useSelector((s) => s.auth);
  const { t } = useTranslation();
  const [setConsent, consentBusy] = useAiConsent();
  // вход по лицу или отпечатку — только в приложении и если на телефоне есть блокировка
  const [lockKind, setLockKind] = useState('none');
  const [lock, setLockState] = useState(lockOn);
  useEffect(() => { findLockKind().then(setLockKind); }, []);

  // ── appSettings: local-only preferences (NOT theme/language) ──
  const defaultSettings = {
    emailNotifications: true,
    pushNotifications: true,
    telegramNotifications: true, telegramMessages: true, telegramMeetings: true, telegramPayments: true, telegramCases: true,
  };

  const loadSettings = () => {
    const saved = localStorage.getItem('appSettings');
    if (saved) {
      try {
        return { ...defaultSettings, ...JSON.parse(saved) };
      } catch (e) {
        return defaultSettings;
      }
    }
    return defaultSettings;
  };

  const [settings, setSettings] = useState(loadSettings);
  const [confirmDialog, setConfirmDialog] = useState(false);
  const [erase, setErase] = useState(false);
  const [phoneInput, setPhoneInput] = useState(user?.phone || '');
  const [phoneCode, setPhoneCode] = useState('');
  const [phoneSent, setPhoneSent] = useState(false);
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsError, setSettingsError] = useState(false);

  const requestPhoneCode = async () => {
    if (!phoneInput.trim() || phoneBusy) return;
    setPhoneBusy(true);
    try {
      const { data } = await api.post('/auth/phone/request', { phone: phoneInput });
      setPhoneSent(true);
      if (data.devCode) setPhoneCode(data.devCode);
      toast.success(t('profile.otpSent'));
    } catch (error) {
      toast.error(error.response?.data?.error || t('phoneAuth.requestErr'));
    } finally {
      setPhoneBusy(false);
    }
  };

  const confirmPhone = async () => {
    if (!phoneCode.trim() || phoneBusy) return;
    setPhoneBusy(true);
    try {
      const { data } = await api.post('/auth/phone/confirm', { phone: phoneInput, code: phoneCode.trim() });
      dispatch(updateProfile(data.user));
      setPhoneInput(data.user.phone || '');
      setPhoneCode('');
      setPhoneSent(false);
      toast.success(t('profile.phoneVerified'));
    } catch (error) {
      toast.error(error.response?.data?.error || t('phoneAuth.verifyErr'));
    } finally {
      setPhoneBusy(false);
    }
  };

  // ── Web-push на это устройство (реальная подписка через Push API) ──
  const [devicePush, setDevicePush] = useState({ checked: false, supported: false, subscribed: false, enabledOnServer: false, busy: false });
  const installEnvironment = getInstallEnvironment();
  useEffect(() => {
    let alive = true;
    pushService.getStatus().then((s) => {
      if (alive) setDevicePush((prev) => ({ ...prev, checked: true, supported: s.supported, subscribed: s.subscribed, enabledOnServer: s.enabledOnServer }));
    });
    return () => { alive = false; };
  }, []);

  const handleTogglePush = async () => {
    if (devicePush.busy) return;
    setDevicePush((p) => ({ ...p, busy: true }));
    try {
      if (devicePush.subscribed) {
        await pushService.disable();
        setDevicePush((p) => ({ ...p, subscribed: false, busy: false }));
        toast.success(t('settings.pushDeviceOff'));
      } else {
        await pushService.enable();
        setDevicePush((p) => ({ ...p, subscribed: true, busy: false }));
        toast.success(t('settings.pushDeviceOn'));
      }
    } catch (e) {
      setDevicePush((p) => ({ ...p, busy: false }));
      const msg = e.message === 'denied' ? t('settings.pushDenied')
        : e.message === 'server-disabled' ? t('settings.pushServerOff')
        : t('settings.pushError');
      toast.error(msg);
    }
  };

  // ── Тема: wired to the SAME mechanism as GlassShell's toggle ──
  const [dark, setDark] = useState(storedDark);
  const toggleDark = () =>
    setDark((prev) => {
      const next = !prev;
      localStorage.setItem(themeKey(), next ? 'dark' : 'light');
      document.documentElement.setAttribute('data-theme', next ? 'dark' : 'light');
      return next;
    });

  // Загружаем настройки с сервера при открытии страницы (сервер — источник истины)
  const fetchSettings = () => {
    let ignore = false;
    setSettingsLoading(true);
    setSettingsError(false);
    api.get('/users/settings')
      .then((res) => {
        const serverSettings = res.data?.settings;
        if (!ignore && serverSettings && Object.keys(serverSettings).length) {
          const merged = { ...defaultSettings, ...serverSettings };
          setSettings(merged);
          localStorage.setItem('appSettings', JSON.stringify(merged));
        }
      })
      .catch(() => { if (!ignore) setSettingsError(true); })
      .finally(() => { if (!ignore) setSettingsLoading(false); });
    return () => { ignore = true; };
  };
  useEffect(() => {
    const cleanup = fetchSettings();
    return cleanup;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Переключатель сохраняется сразу; не сохранился — возвращаем как было
  const handleToggle = async (key) => {
    const value = !settings[key];
    const put = (v) => setSettings((prev) => { const next = { ...prev, [key]: v }; localStorage.setItem('appSettings', JSON.stringify(next)); return next; });
    put(value);
    try {
      await api.put('/users/settings', { settings: { [key]: value } });
      toast.success(t('settings.saved'), { position: 'bottom-center', autoClose: 2000 });
    } catch (err) { put(!value); toast.error(err.response?.data?.error || t('common.error')); }
  };

  const handleLogout = () => {
    signOut();
    toast.success(t('settings.loggedOut'));
    navigate('/login');
  };

  const [wiping, setWiping] = useState(false);
  // Срок хранения сохраняется сразу: это не вид экрана, а то, что произойдёт с данными
  const keepChats = async (days) => {
    const before = settings.aiRetentionDays || 0;
    // Срок короче прежнего может стереть беседы сразу: сначала говорим сколько
    if (days && (!before || days < before)) {
      const count = await clientService.aiChat.staleCount(days).catch(() => null);
      if (count === null) { toast.error(t('common.error')); return; }
      if (count > 0 && !window.confirm(t('settings.aiKeepWarn', { count, n: days }))) return;
    }
    setSettings((prev) => ({ ...prev, aiRetentionDays: days }));
    try {
      await api.put('/users/settings', { settings: { aiRetentionDays: days } });
      toast.success(t(days ? 'settings.aiKeepSaved' : 'settings.aiKeepSavedForever', { n: days }));
    } catch (err) { setSettings((prev) => ({ ...prev, aiRetentionDays: before })); toast.error(err.response?.data?.error || t('common.error')); }
  };
  const wipeChats = async () => {
    if (!window.confirm(t('settings.aiChatsConfirm'))) return;
    setWiping(true);
    try {
      const { deleted } = await clientService.aiChat.deleteAllConversations();
      toast.success(deleted ? t('settings.aiChatsDeleted', { n: deleted }) : t('settings.aiChatsNone'));
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setWiping(false); }
  };

  return (
    <GlassShell active="/settings" title={t('settings.title')} subtitle={t('settings.subtitle')} role={role || 'client'}>
      <div className="set-wrap">
      <SettingsNav deps={[settingsLoading, role]} />
      <div className="set-col">
        {settingsLoading && <div role="status" style={{ ...glassCard, padding: 16, textAlign: 'center', color: 'var(--text3)' }}>{t('common.loading')}</div>}
        {settingsError && <div role="alert" style={{ ...glassCard, padding: 16, color: 'var(--error)', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}><span style={{ flex: 1 }}>{t('settings.loadErrorCached')}</span><button type="button" onClick={fetchSettings} style={{ minHeight: 44, border: '1px solid var(--border)', borderRadius: 10, background: 'transparent', color: 'var(--text)', padding: '8px 14px' }}>{t('common.retry')}</button></div>}
        {/* ── Уведомления ── */}
        <Section
          icon={<NotificationsNoneOutlined sx={{ fontSize: 20 }} />}
          title={t('settings.notifications')}
          subtitle={t('settings.notificationsSub')}
        >
          <Row
            label={t('settings.emailNotif')}
            description={t('settings.emailNotifDesc')}
            control={<Toggle label={t('settings.emailNotif')} on={settings.emailNotifications} onClick={() => handleToggle('emailNotifications')} />}
          />
          <Row
            label={t('settings.pushNotif')}
            description={t('settings.pushNotifDesc')}
            control={<Toggle label={t('settings.pushNotif')} on={settings.pushNotifications} onClick={() => handleToggle('pushNotifications')} />}
          />
          <TelegramRows settings={settings} onToggle={handleToggle} />
          {devicePush.supported && devicePush.enabledOnServer && (
            <Row
              label={t('settings.pushDevice')}
              description={t('settings.pushDeviceDesc')}
               control={<Toggle label={t('settings.pushDevice')} on={devicePush.subscribed} onClick={handleTogglePush} />}
              last
            />
          )}
          {devicePush.checked && !devicePush.supported && !isNative() && !isTelegram() && (
            <Row
              label={t('settings.pushDevice')}
              description={installEnvironment.ios && !installEnvironment.installed ? t('settings.pushInstallRequired') : t('settings.pushUnsupported')}
              control={null}
            />
          )}
        </Section>

        {!isTelegram() && !isNative() && <Section
          icon={<DownloadOutlined sx={{ fontSize: 20 }} />}
          title={t('pwa.installStatus')}
          subtitle={installEnvironment.installed ? t('pwa.installedStatus') : t('pwa.installMessage')}
        >
          <Row
            label={t('pwa.installTitle')}
            description={installEnvironment.installed ? t('pwa.installedStatus') : installEnvironment.iosSafari ? t('pwa.iosInstructions') : t('pwa.installMessage')}
            control={!installEnvironment.installed ? (
              <button type="button" onClick={requestInstallPrompt} style={{ minHeight: 44, padding: '8px 14px', border: '1px solid var(--accent)', borderRadius: 10, background: 'transparent', color: 'var(--text)', fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap', flexShrink: 0 }}>
                {t('pwa.installAction')}
              </button>
            ) : null}
            last
          />
        </Section>}

        {lockKind !== 'none' && <Section icon={<LockOutlined sx={{ fontSize: 20 }} />} title={t(`lock.${lockKind}`)}>
          <Row label={t(`lock.${lockKind}`)} description={t('lock.hint')} control={<Toggle label={t(`lock.${lockKind}`)} on={lock} onClick={async () => { if (lock || await unlockNow(t('lock.reason'))) { setLock(!lock); setLockState(!lock); } }} />} last />
        </Section>}

        {/* ── Двухэтапный вход ── */}
        <div className="set-sec" data-nav={t('settings.nav2fa')}><TwoFactorSection /></div>
        <div className="set-sec" data-nav="Zoom"><ZoomConnectionSection /></div>
        <div className="set-sec" data-nav="LinkedIn"><LinkedInConnectionSection /></div>

        <Section
          icon={<PhoneOutlined sx={{ fontSize: 20 }} />}
          title={t('profile.verifyPhoneTitle')}
          subtitle={t('profile.verifyPhoneHint')}
        >
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <input
              value={phoneInput}
              onChange={(event) => { setPhoneInput(event.target.value); setPhoneSent(false); setPhoneCode(''); }}
              placeholder="+998 90 123 45 67"
              aria-label={t('profile.verifyPhoneTitle')}
              inputMode="tel"
              autoComplete="tel"
              disabled={phoneBusy}
              style={{ flex: 1, minWidth: 200, minHeight: 44, padding: '11px 13px', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--canvas)', color: 'var(--text)', fontFamily: 'inherit', fontSize: 16 }}
            />
            {!phoneSent ? (
              <button type="button" onClick={requestPhoneCode} disabled={phoneBusy || !phoneInput.trim()} style={{ minHeight: 44, padding: '10px 18px', border: 0, borderRadius: 'var(--radius)', background: 'var(--accent)', color: 'var(--on-accent)', fontFamily: 'inherit', cursor: 'pointer' }}>
                {phoneBusy ? t('profile.saving') : t('profile.otpRequest')}
              </button>
            ) : (
              <>
                <input
                  value={phoneCode}
                  onChange={(event) => setPhoneCode(event.target.value)}
                  placeholder={t('profile.otpPlaceholder')}
                  aria-label={t('profile.otpPlaceholder')}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  disabled={phoneBusy}
                  style={{ width: 150, minHeight: 44, padding: '11px 13px', border: '1px solid var(--border)', borderRadius: 'var(--radius)', background: 'var(--canvas)', color: 'var(--text)', fontFamily: 'inherit', fontSize: 16 }}
                />
                <button type="button" onClick={confirmPhone} disabled={phoneBusy || phoneCode.trim().length !== 6} style={{ minHeight: 44, padding: '10px 18px', border: 0, borderRadius: 'var(--radius)', background: 'var(--accent)', color: 'var(--on-accent)', fontFamily: 'inherit', cursor: 'pointer' }}>
                  {phoneBusy ? t('profile.saving') : t('profile.otpConfirm')}
                </button>
              </>
            )}
          </div>
        </Section>

        {/* ── Приватность ── */}
        {role === 'client' && user?.aiMemory !== undefined && (
          <Section title={t('aiMemory.title')}>
            <MemoryList toggle={(p) => <Row label={t('aiMemory.toggle')} description={`${t('aiMemory.desc')} ${t('aiMemory.never')}`} last control={<Toggle label={t('aiMemory.toggle')} {...p} />} />} />
          </Section>
        )}
        {typeof user?.aiConsent === 'boolean' && (
          <Section title="elɘx">
            <Row label={t('aiConsent.setting')} description={t(user.aiConsent ? 'aiConsent.who' : 'aiConsent.off')} last control={<Toggle label={t('aiConsent.setting')} on={user.aiConsent} onClick={() => !consentBusy && setConsent(!user.aiConsent)} />} />
          </Section>
        )}
        {(role || 'client') === 'client' && <Section
          icon={<LockOutlined sx={{ fontSize: 20 }} />}
          title={t('settings.privacy')}
          subtitle={t('settings.privacySub')}
        >
          <Row
            label={t('settings.aiKeep')}
            description={t('settings.aiKeepDesc')}
            control={<select value={settings.aiRetentionDays || 0} onChange={(e) => keepChats(Number(e.target.value))} aria-label={t('settings.aiKeep')}
              style={{ minHeight: 44, padding: '0 10px', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)', background: 'var(--surface)', font: 'inherit', fontSize: 14, color: 'var(--text)' }}>
              <option value={0}>{t('settings.aiKeepForever')}</option>
              <option value={30}>{t('settings.aiKeepDays', { n: 30 })}</option>
              <option value={90}>{t('settings.aiKeepDays', { n: 90 })}</option>
            </select>}
          />
          <Row
            label={t('settings.aiChats')}
            description={t('settings.aiChatsDesc')}
            control={<button type="button" disabled={wiping} onClick={wipeChats} style={{ minHeight: 44, padding: '0 16px', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)', background: 'none', font: 'inherit', fontSize: 14, color: 'var(--error)', cursor: 'pointer', whiteSpace: 'nowrap' }}>{t('settings.aiChatsDelete')}</button>}
            last
          />
        </Section>}

        {/* ── Язык интерфейса ── */}
        <Section
          icon={<LanguageOutlined sx={{ fontSize: 20 }} />}
          title={t('settings.language')}
          subtitle={t('settings.languageSub')}
        >
          <LanguageSwitcher variant="dropdown" />
        </Section>

        {/* ── Тема ── */}
        <Section
          icon={<DarkModeOutlined sx={{ fontSize: 20 }} />}
          title={t('settings.theme')}
          subtitle={t('settings.themeSub')}
        >
          <Row
            label={t('settings.darkTheme')}
            description={t('settings.darkThemeDesc')}
             control={<Toggle label={t('settings.darkTheme')} on={dark} onClick={toggleDark} />}
            last
          />
          <div
            style={{
              marginTop: 16,
              padding: 18,
              borderRadius: 'var(--radius)',
              background: 'var(--canvas)',
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12 }}>{t('settings.themePreview')}</div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  background: 'var(--accent)',
                  flexShrink: 0,
                }}
              />
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14, fontWeight: 500, color: 'var(--text)' }}>eMaslaXat</div>
                <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>
                  {t('settings.themePreviewCard')}
                </div>
              </div>
            </div>
          </div>
        </Section>

        {/* ── Выход из аккаунта ── */}
        <div style={{ ...glassCard, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <LogoutOutlined sx={{ fontSize: 20, color: 'var(--error)' }} />
              <span style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)' }}>{t('settings.logout')}</span>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 6 }}>
              {t('settings.logoutDesc')}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setConfirmDialog(true)}
            style={{
              flexShrink: 0,
              padding: '13px 26px',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--border)',
              background: 'transparent',
              color: 'var(--error)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 13,
              fontWeight: 500,
              letterSpacing: 0,
              textTransform: 'none',
              transition: 'all 0.2s',
            }}
          >
            {t('settings.logoutBtn')}
          </button>
        </div>

        {/* ── Удалить аккаунт: App Store 5.1.1(v) и Google Play требуют начать удаление в самом приложении ── */}
        <button type="button" className="console-btn" onClick={() => setErase(true)} style={{ alignSelf: 'flex-start', minHeight: 44, padding: '8px 2px', border: 0, background: 'none', color: 'var(--text2)', fontFamily: 'inherit', fontSize: 14, textDecoration: 'underline', textUnderlineOffset: 3, cursor: 'pointer' }}>{t('erase.open')}</button>
        <ConfirmDialog
          open={erase}
          title={t('erase.title')}
          message={t('erase.text')}
          confirmLabel={t('erase.go')}
          danger
          withReason
          reasonLabel={t('erase.why')}
          onClose={() => setErase(false)}
          onConfirm={async (why) => {
            try {
              const { data } = await api.post('/support/delete-account', { reason: why || '' });
              toast.success(t(data?.mailed ? 'erase.sentMail' : 'erase.sent'));
            } catch { toast.error(t('erase.fail')); }
            setErase(false);
          }}
        />

        {/* ── Info footer ── */}
        <div style={{ fontSize: 12, color: 'var(--text3)', textAlign: 'center', padding: '4px 0 8px' }}>
          {t('settings.syncNote')}
        </div>
      </div>

      {/* ── Logout confirmation dialog ── */}
      <Dialog
        open={confirmDialog}
        onClose={() => setConfirmDialog(false)}
        PaperProps={{
          sx: {
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius)',
            boxShadow: 'var(--card-shadow)',
            color: 'var(--text)',
          },
        }}
      >
        <DialogTitle sx={{ color: 'var(--text)', fontWeight: 500, letterSpacing: 0 }}>
          {t('settings.logoutConfirmTitle')}
        </DialogTitle>
        <DialogContent>
          <div style={{ color: 'var(--text2)', marginTop: 6, fontSize: 14 }}>
            {t('settings.logoutConfirmText')}
          </div>
        </DialogContent>
        <DialogActions sx={{ p: 2, gap: 1 }}>
          <button
            type="button"
            onClick={() => setConfirmDialog(false)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 18px',
              borderRadius: 'var(--radius)',
              border: '1px solid var(--border)',
              background: 'transparent',
              color: 'var(--text2)',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 13,
              fontWeight: 500,
              textTransform: 'none',
              letterSpacing: 0,
            }}
          >
            <CloseOutlined sx={{ fontSize: 17 }} /> {t('settings.cancel')}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              padding: '10px 18px',
              borderRadius: 'var(--radius)',
              border: 'none',
              background: 'var(--error)',
              color: '#FFFFFF',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontSize: 13,
              fontWeight: 500,
              textTransform: 'none',
              letterSpacing: 0,
            }}
          >
            <CheckOutlined sx={{ fontSize: 17 }} /> {t('settings.logoutBtn')}
          </button>
        </DialogActions>
      </Dialog>
      </div>
    </GlassShell>
  );
};

export default SettingsPageGlass;
