import api from './api';

const post = async (url, body) => (await api.post(`/matters${url}`, body)).data;

/** Ведение дела по часам: предложение, таймер, счета. Одни адреса для юриста и клиента. */
const matterService = {
  menu: async () => (await api.get('/matters/menu')).data,
  invite: (body) => post('/invites', body),
  askLead: (consultationId) => post('/ask', { consultationId }),
  revokeInvite: async (id) => (await api.delete(`/matters/invites/${id}`)).data,
  seeInvite: async (token) => (await api.get(`/matters/invites/link/${encodeURIComponent(token)}`)).data,
  acceptInvite: (token, caseId) => post(`/invites/link/${encodeURIComponent(token)}/accept`, { caseId: caseId || undefined }),
  list: async (caseId) => (await api.get('/matters', { params: { caseId } })).data,
  clients: async () => (await api.get('/matters/clients')).data,
  forecast: async (params) => (await api.get('/matters/forecast', { params })).data,
  offer: (body) => post('', body),
  act: (id, action, body) => post(`/${id}/${action}`, body),
  sharedCase: async (id) => (await api.get(`/matters/${id}/case`)).data,
  askBoard: async (id, question, history) => (await api.post(`/matters/${id}/case/board/ask`, { question, history })).data,
  saveBoard: async (id, board) => (await api.put(`/matters/${id}/case/board`, board)).data,
  ownBoard: async (id) => (await api.get(`/matters/${id}/board`)).data,
  saveOwnBoard: async (id, board) => (await api.put(`/matters/${id}/board`, board)).data,
  sharedChainPdf: async (id) => (await api.get(`/matters/${id}/case/chain.pdf`, { responseType: 'blob' })).data,
  sharedDocument: async (id, documentId) => (await api.get(`/matters/${id}/case/documents/${documentId}`, { responseType: 'blob' })).data,
  conflicts: async (params) => (await api.get('/matters/conflicts', { params })).data,
  deadlines: async () => (await api.get('/matters/deadlines')).data,
  moveConsultation: async (id, preferredDate, preferredTime) => (await api.patch(`/consultations/${id}/reschedule`, { preferredDate, preferredTime })).data,
  addDeadline: (id, body) => post(`/${id}/deadlines`, body),
  removeDeadline: async (id, deadlineId) => (await api.delete(`/matters/${id}/deadlines/${deadlineId}`)).data,
  removeEntry: async (id, entryId) => (await api.delete(`/matters/${id}/entries/${entryId}`)).data,
  sheets: async () => (await api.get('/matters/sheets')).data,
  sendSheet: (id, body) => post(`/${id}/sheets`, body),
  practice: async (days) => (await api.get('/matters/practice', { params: { days } })).data,
  clientsOverview: async () => (await api.get('/matters/clients/overview')).data,
  clientReport: async (clientId, month) => (await api.get(`/matters/clients/${clientId}/report`, { params: { month: month || undefined } })).data,
  clientReportPdf: async (clientId, month) => (await api.get(`/matters/clients/${clientId}/report.pdf`, { params: { month: month || undefined }, responseType: 'blob' })).data,
  sendClientReport: (clientId, month) => post(`/clients/${clientId}/report/send`, { month: month || undefined }),
  reportEntry: (matterId, entryId, off, reason) => post(`/${matterId}/entries/${entryId}/report`, { off, reason }),
  autoPreview: async () => (await api.get('/matters/clients/auto-preview')).data,
  planSeen: (notificationId) => post(`/plans/${notificationId}/seen`),
  planCant: (notificationId, consultationId) => post(`/plans/${notificationId}/cant`, { consultationId }),
  remindPayment: (clientId) => post(`/clients/${clientId}/remind-payment`),
  remindSheet: (sheetId) => post(`/sheets/${sheetId}/remind`),
  fillSheet: (sheetId, values) => post(`/sheets/${sheetId}/fill`, { values }),
  getInvoice: async (id) => (await api.get(`/matters/invoices/${id}`)).data,
  invoiceAct: (id, action, body) => post(`/invoices/${id}/${action}`, body),
};

export default matterService;
