import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Box } from '@mui/material';
import { Forum } from '../../components/UI/iconSet';
import GlassShell from '../../components/GlassKit/GlassShell';
import { OfflineAlert, PagePagination, PageState } from '../../components/Client/CabinetUI';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import useOnlineStatus from '../../hooks/useOnlineStatus';
import { localeForLanguage } from '../../utils/consultationLocale';
import './messages.css';

const MessagesPage = () => {
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const online = useOnlineStatus();
  const [page, setPage] = useState(1);
  const [state, setState] = useState({ loading: true, error: null, conversations: [], totalPages: 1, totalUnread: 0 });
  const load = async () => {
    setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const data = await clientService.cabinet.getMessages({ page, limit: 20 });
      setState({ loading: false, error: null, conversations: data.conversations, totalPages: data.totalPages || 1, totalUnread: data.totalUnread || 0 });
    } catch (error) {
      setState((current) => ({ ...current, loading: false, error }));
    }
  };
  useEffect(() => { load(); }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  // один юрист — одна строка: пустые встречи прячем, если с ним уже есть переписка или строка выше
  // shortcut: прячем в пределах страницы списка; если встреч станет больше 20, отбирать на сервере
  const partnerOf = (c) => c.partner || c.lawyer || c.participant || {};
  const rows = [...state.conversations].sort((a, b) => Boolean(b.lastMessage) - Boolean(a.lastMessage))
    .filter((c, i, all) => c.lastMessage || !partnerOf(c).id || !all.slice(0, i).some((x) => partnerOf(x).id === partnerOf(c).id));
  const when = (value) => {
    if (!value) return '';
    const d = new Date(value); const today = d.toDateString() === new Date().toDateString();
    return d.toLocaleString(localeForLanguage(language), today ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });
  };

  return <GlassShell active="/messages" title={t('cabinet.messages')} subtitle={t('cabinet.unreadTotal', { count: state.totalUnread })}>
    <Box sx={{ maxWidth: 900, mx: 'auto' }}>
      <OfflineAlert online={online} text={t('cabinet.offline')} />
      <PageState loading={state.loading} error={state.error} onRetry={load} empty={!state.conversations.length} emptyIcon={<Forum />} emptyTitle={t('cabinet.noMessages')} emptySubtitle={t('cabinet.noMessagesHint')}>
        <div className="msg-list">
          {rows.map((conversation) => {
            const lawyer = partnerOf(conversation);
            const status = conversation.consultationStatus || conversation.status;
            const id = conversation.consultationId || conversation.id;
            const last = conversation.lastMessage;
            return <button type="button" key={id} className={conversation.unreadCount ? 'fresh' : undefined} onClick={() => navigate(`/consultations/chat/${id}`)}>
              <Avatar src={lawyer.avatar}>{lawyer.name?.[0]}</Avatar>
              <b>{lawyer.name || conversation.lawyerName}</b>
              <time dateTime={last?.createdAt}>{last ? when(last.createdAt) : ''}</time>
              <p>{last?.excerpt || last?.text || conversation.excerpt || (status ? t(`consultations.status_${status}`) : t('cabinet.noMessagePreview'))}</p>
              {conversation.unreadCount > 0 && <i aria-label={t('cabinet.unreadTotal', { count: conversation.unreadCount })}>{conversation.unreadCount}</i>}
            </button>;
          })}
        </div>
        <PagePagination page={page} totalPages={state.totalPages} onChange={setPage} label={t('cabinet.pagination')} />
      </PageState>
    </Box>
  </GlassShell>;
};

export default MessagesPage;
