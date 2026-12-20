import React, { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import LoadingSpinner from '../../components/UI/LoadingSpinner';
import clientService from '../../services/clientService';
import { pendingInvite } from '../../utils/pendingInvite';
import { forgetGuest, pendingGuest } from '../../utils/guestAsk';
import { caseTitleFrom } from '../AI/aiFormat';

/**
 * Первый экран клиента после входа любым способом. Разбор, полученный до входа, становится первой беседой и делом;
 * приглашение юриста важнее; черновик с главной открывает форму дела; иначе — чистый чат.
 */
export default function StartPage() {
  const [invite] = useState(pendingInvite);
  const [guest] = useState(() => (invite ? null : pendingGuest())); // с приглашением разбор подождёт следующего захода
  const [to, setTo] = useState(guest ? null : {});
  const asked = useRef(false);

  useEffect(() => {
    if (!guest || asked.current) return;
    asked.current = true;
    (async () => {
      try {
        const { conversationId } = await clientService.aiChat.claimGuest(guest.claim);
        forgetGuest();
        // дело — удобство: не создалось — беседа с ответом всё равно на месте
        await clientService.cabinet.createCase({ title: caseTitleFrom(guest.question), conversationId, status: 'collecting_documents' }).catch(() => {});
        setTo({ conversationId });
      } catch (err) {
        // ключ истёк или уже использован — вопрос не теряем: он ляжет в форму нового дела. Сбой сети — попробуем при следующем входе
        if (err.response?.status === 404) { forgetGuest(); sessionStorage.setItem('caseDraft', guest.question); }
        setTo({});
      }
    })();
  }, [guest]);

  if (!to) return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--canvas)' }}><LoadingSpinner /></div>;
  if (invite) return <Navigate to={invite} state={{ fresh: true }} replace />;
  if (to.conversationId) return <Navigate to="/ai-chat" state={{ conversationId: to.conversationId }} replace />;
  return <Navigate to={sessionStorage.getItem('caseDraft') ? '/cases' : '/ai-chat'} state={{ fresh: true }} replace />;
}
