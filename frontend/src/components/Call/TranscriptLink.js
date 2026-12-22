import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from 'react-query';
import { useTranslation } from '../../i18n';
import { CALL_RECORD_SHOWN, transcriptApi } from './callRecord';

/** Ссылка на расшифровку, если разговор записывали. */
const TranscriptLink = ({ id, className = 'thread-action' }) => {
  const { t } = useTranslation();
  const { data } = useQuery(['transcript', id], () => transcriptApi.get(id), { retry: false, staleTime: 30000, enabled: CALL_RECORD_SHOWN });
  if (!CALL_RECORD_SHOWN || !['recording', 'processing', 'ready', 'failed'].includes(data?.status)) return null;
  return <Link className={className} to={`/consultations/${id}/transcript`}>{t(data.status === 'ready' ? 'record.open' : 'record.openSoon')}</Link>;
};

export default TranscriptLink;
