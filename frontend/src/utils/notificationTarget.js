import { CALL_RECORD_SHOWN } from '../components/Call/callRecord';

const FIXED = {
  verification_request: '/admin/lawyers', withdrawal: '/lawyer/analytics', support_reply: '/help', support_ticket: '/admin/support',
  verification: '/lawyer/profile/edit', sheet_request: '/draft', client_report: '/documents', client_report_sent: '/lawyer/clients',
  client_report_preview: '/lawyer/clients', call_time: '/lawyer/matters', client_cant: '/lawyer/consultations', sheet_filled: '/lawyer/templates',
  new_review: '/lawyer/reviews',
};

/** Какой экран открывает уведомление: [путь, настройки перехода]. Пусто — открывать нечего. */
export const notificationTarget = ({ type, metadata }, role) => {
  const m = metadata || {};
  if (FIXED[type]) return [FIXED[type]];
  if ((type === 'case_document' || type === 'chat_message') && m.consultationId) return [`/consultations/chat/${m.consultationId}`];
  if (type === 'case_document' && m.matterId) return [`/lawyer/matters/${m.matterId}/case`]; // справка клиента в открытых юристу материалах
  if (type === 'call_transcript' && CALL_RECORD_SHOWN) return [`/consultations/${m.consultationId}/transcript`];
  if (type === 'case_analyzed') return [`/cases/${m.caseId}`];
  if (type === 'invoice') return [`/invoices/${m.invoiceId}`];
  if (type === 'review_reply' && m.lawyerId) return [`/lawyers/${m.lawyerId}`];
  if (type === 'client_plan_seen') return [`/lawyer/clients/${m.clientId}?month=${m.month}`];
  if (type.startsWith('matter_')) {
    // клиент просит вести дело: форма условий сразу с ним
    // клиент открыл досье или напомнил — сразу в досье этого дела, а не в общий список
    if (role === 'lawyer' && m.matterId && ['matter_case_shared', 'matter_case_nudge'].includes(type)) return [`/lawyer/matters/${m.matterId}/case`];
    if (role === 'lawyer') return ['/lawyer/matters', { state: { consultationId: m.consultationId } }];
    return [m.caseId ? `/cases/${m.caseId}` : '/payments'];
  }
  if (type === 'case_deadline') {
    if (role === 'lawyer') return ['/lawyer/deadlines']; // дело клиента юристу не открыть: его сроки — на своей странице
    return [m.clientCaseId || m.caseId ? `/cases/${m.clientCaseId || m.caseId}` : '/deadlines'];
  }
  // /consultations — страница клиента: юриста оттуда выбрасывало на главную кабинета
  if (m.consultationId) return [m.missedCall ? `/consultations/video/${m.consultationId}` : role === 'lawyer' ? '/lawyer/consultations' : '/consultations'];
  return [];
};
