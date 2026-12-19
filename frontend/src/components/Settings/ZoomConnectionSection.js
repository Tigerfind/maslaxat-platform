import React, { useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { VideocamOutlined } from '@mui/icons-material';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { useTranslation } from '../../i18n';

const ZoomConnectionSection = () => {
  const { t } = useTranslation();
  const role = useSelector((state) => state.auth.role);
  const [state, setState] = useState({ loading: true, enabled: false, connected: false, connection: null });
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/zoom/status').then(({ data }) => setState({ loading: false, ...data })).catch(() => setState((current) => ({ ...current, loading: false })));
  useEffect(() => { if (role === 'lawyer') load(); }, [role]);
  if (role !== 'lawyer') return null;

  const connect = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/zoom/oauth/authorize');
      window.location.assign(data.authorizationUrl);
    } catch (error) { toast.error(error.response?.data?.error || t('zoom.connectErr')); setBusy(false); }
  };
  const disconnect = async () => {
    if (!window.confirm(t('zoom.confirmOff'))) return;
    setBusy(true);
    try {
      const { data } = await api.delete('/zoom/connection');
      await load();
      toast.info(data.affectedConsultations ? `${t('zoom.moved')}: ${data.affectedConsultations}` : t('zoom.offDone'));
    } catch (error) {
      toast.error(error.response?.data?.error || t('zoom.offErr'));
    } finally { setBusy(false); }
  };

  return (
    <section style={{ padding: 24, borderTop: '1px solid var(--border)', color: 'var(--text2)', fontSize: 14 }}>
      <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '0 0 8px', fontSize: 15, fontWeight: 600, color: 'var(--text)' }}><VideocamOutlined /> {t('zoom.title')}</h3>
      {state.loading ? <p>{t('zoom.checking')}</p> : !state.enabled ? <p style={{ margin: 0 }}>{t('zoom.notSet')}</p> : state.connected ? (
        <><p>{t('zoom.connected')}{state.connection?.zoomEmail ? `: ${state.connection.zoomEmail}` : ''}</p><button type="button" disabled={busy} onClick={disconnect}>{t('zoom.off')}</button></>
      ) : <button type="button" disabled={busy} onClick={connect}>{t('zoom.on')}</button>}
    </section>
  );
};

export default ZoomConnectionSection;
