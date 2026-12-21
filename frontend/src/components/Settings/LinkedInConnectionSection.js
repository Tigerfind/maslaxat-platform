import React, { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { useTranslation } from '../../i18n';

// Как «Подключить» у Telegram в тех же настройках
const linkBtn = { minHeight: 44, padding: '8px 14px', border: '1px solid var(--accent)', borderRadius: 10, background: 'transparent', color: 'var(--text)', fontFamily: 'inherit', fontSize: 14, cursor: 'pointer' };

/** Юрист с аккаунтом по почте привязывает LinkedIn здесь: потом входит им и берёт фото. */
const LinkedInConnectionSection = () => {
  const { t } = useTranslation();
  const role = useSelector((state) => state.auth.role);
  const location = useLocation();
  const navigate = useNavigate();
  const [state, setState] = useState({ loading: true, enabled: false, connected: false, account: null });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (role !== 'lawyer') return;
    api.get('/auth/linkedin/link/status')
      .then(({ data }) => setState({ loading: false, ...data }))
      .catch(() => setState((current) => ({ ...current, loading: false })));
  }, [role]);
  // Возврат из LinkedIn: /settings?linkedin=connected — сказать один раз и убрать метку из адреса
  useEffect(() => {
    if (new URLSearchParams(location.search).get('linkedin') !== 'connected') return;
    toast.success(t('linkedinLink.done'), { toastId: 'linkedin-linked' }); // toastId: один тост, даже если эффект сработал дважды
    navigate(location.pathname, { replace: true });
  }, [location.search, location.pathname, navigate, t]);
  if (role !== 'lawyer') return null;

  const connect = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/auth/linkedin/link/start');
      localStorage.setItem('linkedin-binding', data.binding); // как в SocialLogin: возврат может прийти в другой вкладке
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      toast.error(error.response?.data?.error || t('linkedinLink.startErr'));
      setBusy(false);
    }
  };

  const email = state.account?.providerEmail;
  return (
    <section style={{ padding: 24, borderTop: '1px solid var(--border)', color: 'var(--text2)', fontSize: 14 }}>
      <h3 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 600, color: 'var(--text)' }}>{t('linkedinLink.title')}</h3>
      {state.loading ? <p style={{ margin: 0 }}>{t('linkedinLink.checking')}</p>
        : state.connected ? <p style={{ margin: 0 }}>{email ? t('linkedinLink.linkedAs', { email }) : t('linkedinLink.linked')}</p>
          : !state.enabled ? <p style={{ margin: 0 }}>{t('linkedinLink.off')}</p>
            : <><p style={{ margin: '0 0 12px' }}>{t('linkedinLink.notLinked')}</p><button type="button" disabled={busy} onClick={connect} style={linkBtn}>{t('linkedinLink.link')}</button></>}
    </section>
  );
};

export default LinkedInConnectionSection;
