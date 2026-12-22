import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material';
import { Archive, Edit } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import BookingModal from '../../components/BookingModal';
import CaseAnalysis from '../../components/Client/CaseAnalysis';
import DocNotes from '../../components/Client/DocNotes';
import CaseThread from '../../components/Thread/CaseThread';
import PathLine from '../../components/Thread/PathLine';
import ClientMatters from '../../components/Matters/ClientMatters';
import ShareCase from '../../components/Matters/ShareCase';
import { cabinetCardSx, formatDateTime, OfflineAlert, PageState, PrimaryButton } from '../../components/Client/CabinetUI';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import { tellNews, useNews } from '../../utils/news';
import useOnlineStatus from '../../hooks/useOnlineStatus';
import { CASE_EDITABLE_STATUSES } from './CasesPage';
import { useBookingOpen } from '../../utils/booking';

const CaseDetailsPage = () => {
  const { caseId } = useParams();
  const navigate = useNavigate();
  const asked = useLocation().hash.slice(1); // из меню приходят сразу к нужному разделу: #documents, #deadlines, #hours
  const { t, language } = useTranslation();
  const online = useOnlineStatus();
  const [state, setState] = useState({ loading: true, error: null, item: null });
  const [editOpen, setEditOpen] = useState(false);
  const [form, setForm] = useState({});
  const [linkType, setLinkType] = useState(null);
  const [linkId, setLinkId] = useState('');
  const [linkOptions, setLinkOptions] = useState([]);
  const [bookingFor, setBooking] = useState(null);
  const booking = useBookingOpen();
  const [active, setActive] = useState([]); // активные почасовые дела: сообщает список ниже
  const [shown, setShown] = useState(3); // сколько событий истории видно; остальное вытягивается за конец нити

  // silent — обновить дело, не убирая страницу под скелетон
  const load = async (silent = false) => {
    if (!silent) setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const response = await clientService.cabinet.getCase(caseId);
      const item = response.case || response;
      setState({ loading: false, error: null, item });
      setForm({ title: item.title || '', description: item.description || '', status: item.status || 'draft' });
    } catch (error) { setState((current) => ({ ...current, loading: false, error })); }
  };
  useEffect(() => { load(); }, [caseId]); // eslint-disable-line react-hooks/exhaustive-deps
  useNews(() => load(true));
  const ready = Boolean(state.item);
  useEffect(() => { if (ready && asked) document.getElementById(asked)?.scrollIntoView({ block: 'start' }); }, [ready, asked, active.length]);

  const save = async () => { try { await clientService.cabinet.updateCase(caseId, form); setEditOpen(false); await load(true); tellNews(); } catch { toast.error(t('common.error')); } };
  const archive = async () => { try { await clientService.cabinet.archiveCase(caseId, true); navigate('/cases'); } catch { toast.error(t('common.error')); } };
  const openLink = async (type) => {
    setLinkType(type); setLinkId(''); setLinkOptions([]);
    try {
      const data = type === 'consultation' ? await clientService.consultations.getConsultations({ bucket: 'all', limit: 100 }) : await clientService.documents.getDocuments({ limit: 100 });
      setLinkOptions(type === 'consultation' ? data.consultations || [] : data.documents || []);
    } catch { toast.error(t('common.error')); setLinkType(null); }
  };
  const link = async () => { if (!linkId) return; try { await clientService.cabinet.linkCaseItem(caseId, { type: linkType, id: linkId }); setLinkType(null); await load(); } catch { toast.error(t('common.error')); } };
  const unlink = async (type, id) => { try { await clientService.cabinet.unlinkCaseItem(caseId, type, id); await load(); } catch { toast.error(t('common.error')); } };

  const item = state.item;
  // Где человек на пути: досье собрано → говорил с юристом → юрист ведёт дело 
  const led = active.length > 0;
  const pathStep = led ? 3 : (item?.consultations || []).length ? 2 : 1;
  const primaryLawyer = item?.lawyer || item?.lawyers?.[0] || null;
  const otherLawyers = (item?.lawyers || []).filter((lawyer) => lawyer.id !== primaryLawyer?.id);
  const timeline = item?.timeline || item?.events || [];
  const conversations = item?.conversations || [];
  const messageCount = typeof item?.messages === 'number' ? item.messages : (item?.messages?.count ?? item?.messagesCount ?? 0);
  const rebook = async () => {
    if (!primaryLawyer?.id) return;
    try {
      const current = await clientService.lawyers.getBookableLawyerDetails(primaryLawyer.id);
      if (!current) throw new Error('not-bookable');
      const latest = (item.consultations || []).find((consultation) => consultation.lawyer?.id === primaryLawyer.id) || null;
      setBooking({ lawyer: current, initialConsultation: latest });
    } catch { toast.error(t('cabinet.bookingUnavailable')); }
  };

  const sections = item ? [
    { key: 'consultations', items: item.consultations || [], open: (entry) => navigate(`/consultations/${entry.id}`), unlink: true },
    { key: 'messages', items: conversations, open: (entry) => navigate(`/consultations/chat/${entry.consultationId}`), title: `${t('cabinet.messages')}: ${messageCount} · ${t('cabinetDetail.conversations')}: ${item.conversationsCount ?? conversations.length}` },
    { key: 'documents', items: item.documents || [], open: () => navigate('/documents'), unlink: true, extra: { label: t('draft.title'), onClick: () => navigate(`/draft?case=${caseId}`) } },
    { key: 'deadlines', items: item.deadlines || [], open: () => navigate('/deadlines'), extra: { label: t('calc.fromCase'), onClick: () => navigate(`/calc?case=${caseId}`) } },
  ] : [];
  // Всё дело одной нитью: юрист, разделы (раскрываются на месте) и история, которая вытягивается дальше
  const nodes = item ? [
    ...(primaryLawyer ? [{ id: 'lawyer', when: t('cabinet.assignedLawyer'), title: primaryLawyer.name, actions: [
      { label: t('cabinet.profile'), onClick: () => navigate(`/lawyers/${primaryLawyer.id}`) },
      ...(booking ? [{ label: t('cabinet.bookAgain'), onClick: rebook }] : []),
      ...otherLawyers.map((lawyer) => ({ label: lawyer.name, onClick: () => navigate(`/lawyers/${lawyer.id}`) })),
    ] }] : []),
    ...sections.map(({ key, items, open, unlink: canUnlink, extra, title }) => ({
      id: key, title: title || t(`cabinet.${key}`), count: title ? undefined : items.length,
      text: items.length ? undefined : t('cabinet.sectionEmpty'),
      body: items.map((entry) => <div key={entry.id || entry.consultationId} className="thread-item">
        <span><b>{entry.title || entry.name || entry.question || t(`cabinet.${key}`)}</b><small>{formatDateTime(entry.dueAt || entry.scheduledStartAt || entry.createdAt, language)}</small></span>
        <button type="button" className="thread-action" onClick={() => open(entry)}>{t('cabinet.open')}</button>
        {canUnlink && <button type="button" className="thread-action danger" onClick={() => unlink(key.slice(0, -1), entry.id)}>{t('cabinetDetail.unlink')}</button>}
        {key === 'documents' && <DocNotes notes={entry.aiAnalysis?.notes} />}
      </div>),
      actions: [...(extra ? [extra] : []), ...(canUnlink ? [{ label: t('cabinet.linkExisting'), onClick: () => openLink(key.slice(0, -1)) }] : [])],
    })),
    ...timeline.slice(0, shown).map((event) => ({ id: `e-${event.id}`, when: formatDateTime(event.createdAt, language), title: event.title || t(`caseEvents.${event.eventType || event.type}`), note: event.eventType === 'ai_step_done' ? event.metadata?.title : undefined })),
  ] : [];

  return <GlassShell active="/cases" title={item?.title || t('cabinet.caseDetails')} subtitle={item ? t(`caseStatus.${item.status || 'draft'}`) : ''}>
    <Box sx={{ maxWidth: 1050, mx: 'auto' }}><OfflineAlert online={online} text={t('cabinet.offline')} /><PageState loading={state.loading} error={state.error} onRetry={() => load()}>{item && <>
      <Box sx={{ ...cabinetCardSx, mb: 2 }}><Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1 }}><Box><Typography variant="h5">{item.title}</Typography>{item.analysisStatus
        ? item.description && <details style={{ marginTop: 8, color: 'var(--text2)' }}><summary style={{ cursor: 'pointer', fontSize: 14, minHeight: 28 }}>{t('cases.yourStory')}</summary><Typography sx={{ mt: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.description}</Typography></details>
        : <Typography color="var(--text2)" sx={{ mt: 1, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{item.description || t('cabinet.noDescription')}</Typography>}</Box><Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}><Button startIcon={<Edit />} onClick={() => setEditOpen(true)}>{t('common.edit')}</Button><Button color="warning" startIcon={<Archive />} onClick={archive}>{t('cabinet.archive')}</Button></Box></Box></Box>
      {!item.archivedAt && <Box sx={{ mb: 3 }}>
        {/* юрист — возможность, а не шаг: путь виден, только когда человек сам к юристу обратился */}
        {pathStep > 1 && <PathLine step={pathStep} />}
        <p className="thread-stage-hint">{t(pathStep > 1 ? `path.next${pathStep}` : 'cases.selfHint')}</p>
        {pathStep < 3 && <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 20px', mt: 1 }}>
          <button type="button" className="console-btn primary" onClick={() => navigate(`/cases/${caseId}/board`)}>{t('cases.openBoard')}</button>
          <button type="button" className="thread-action" onClick={() => navigate('/ai-chat', { state: item.conversationId ? { conversationId: item.conversationId } : undefined })}>{t('path.askAi')}</button>
          {booking && <button type="button" className="thread-action" onClick={() => (primaryLawyer ? rebook() : navigate('/lawyers', { state: { caseId } }))}>{t(primaryLawyer ? 'path.hour' : 'menu.callLawyer')}</button>}
        </Box>}
        {active.map((m) => <ShareCase key={m.id} matter={m} />)}
      </Box>}
      <div id="hours" style={{ scrollMarginTop: 80 }} /><ClientMatters caseId={caseId} onList={(list) => setActive(list.filter((m) => m.status === 'active'))} />
      {!item.archivedAt && <CaseAnalysis caseId={caseId} description={item.description || ''} documents={item.documents} onChanged={() => load(true)} />}
      <CaseThread key={asked} defaultOpen={sections.some((s) => s.key === asked) ? asked : sections.find((s) => s.items.length)?.key} nodes={nodes} onPull={shown < timeline.length ? () => setShown(shown + 10) : undefined} pullLabel={t('cabinet.threadPull')} />
    </>}</PageState></Box>
    <Dialog open={editOpen} onClose={() => setEditOpen(false)} fullWidth><DialogTitle>{t('cabinet.editCase')}</DialogTitle><DialogContent sx={{ display: 'grid', gap: 2, pt: '12px !important' }}><TextField required label={t('cabinet.caseTitle')} value={form.title || ''} onChange={(event) => setForm({ ...form, title: event.target.value })} /><TextField multiline minRows={4} label={t('cabinet.description')} value={form.description || ''} onChange={(event) => setForm({ ...form, description: event.target.value })} /><TextField select label={t('cabinet.status')} value={form.status || 'draft'} onChange={(event) => setForm({ ...form, status: event.target.value })}>{CASE_EDITABLE_STATUSES.map((status) => <MenuItem key={status} value={status}>{t(`caseStatus.${status}`)}</MenuItem>)}</TextField></DialogContent><DialogActions><Button onClick={() => setEditOpen(false)}>{t('common.cancel')}</Button><PrimaryButton onClick={save}>{t('common.save')}</PrimaryButton></DialogActions></Dialog>
    <Dialog open={!!linkType} onClose={() => setLinkType(null)} fullWidth maxWidth="xs"><DialogTitle>{t('cabinet.linkExisting')}</DialogTitle><DialogContent><TextField select autoFocus fullWidth label={t('cabinet.linkExisting')} value={linkId} onChange={(event) => setLinkId(event.target.value)} sx={{ mt: 1 }}>{linkOptions.map((option) => <MenuItem key={option.id} value={option.id}>{option.title || option.name || option.question || formatDateTime(option.scheduledStartAt || option.createdAt, language)}</MenuItem>)}</TextField></DialogContent><DialogActions><Button onClick={() => setLinkType(null)}>{t('common.cancel')}</Button><PrimaryButton disabled={!linkId} onClick={link}>{t('cabinet.link')}</PrimaryButton></DialogActions></Dialog>
    <BookingModal open={!!bookingFor} lawyer={bookingFor?.lawyer || {}} caseId={caseId} initialConsultation={bookingFor?.initialConsultation || null} onClose={() => setBooking(null)} />
  </GlassShell>;
};

export default CaseDetailsPage;
