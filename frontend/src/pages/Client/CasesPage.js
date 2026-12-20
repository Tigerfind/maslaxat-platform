import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography, useMediaQuery } from '@mui/material';
import { Add, Archive, FolderShared, Search } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import { withUndo } from '../../components/UI/SwipeRow';
import { PhoneItem, PhoneSheet } from '../../components/GlassKit/PhoneChrome';
import NewCase from '../../components/Client/NewCase';
import { POSITION_COLOR, RISK_COLOR } from '../../components/Client/caseUi';
import { cabinetCardSx, formatDateTime, OfflineAlert, PagePagination, PageState, PrimaryButton } from '../../components/Client/CabinetUI';
import clientService from '../../services/clientService';
import { useTranslation } from '../../i18n';
import useOnlineStatus from '../../hooks/useOnlineStatus';

export const CASE_STATUSES = ['draft', 'collecting_documents', 'lawyer_review', 'consultation_scheduled', 'in_progress', 'waiting_for_client', 'waiting_for_lawyer', 'resolved', 'closed', 'archived'];
export const CASE_EDITABLE_STATUSES = CASE_STATUSES.filter((status) => status !== 'archived');
const EMPTY = { title: '', description: '', status: 'draft' };

// Итог разбора одной строкой: позиция, высокие риски, сделанные шаги
const CaseVerdict = ({ analysis }) => {
  const { t } = useTranslation();
  if (!analysis) return null;
  const { status, position, highRisks, steps, doneSteps } = analysis;
  const ready = status === 'ready';
  return <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', mb: 1, fontSize: 13, color: 'var(--text2)' }}>
    <Box component="span" sx={{ color: ready ? POSITION_COLOR[position] : 'var(--text2)', fontWeight: 600 }}>{t(ready ? `cases.position_${position}` : `cases.status_${status}`)}</Box>
    {highRisks > 0 && <span style={{ color: RISK_COLOR.high }}>{t('cases.highRisks', { n: highRisks })}</span>}
    {steps > 0 && <span>{t('cases.stepsDone', { done: doneSteps, all: steps })}</span>}
  </Box>;
};

const CasesPage = () => {
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const online = useOnlineStatus();
  const [query, setQuery] = useState('');
  const [archived, setArchived] = useState(false);
  const [page, setPage] = useState(1);
  const isPhone = useMediaQuery('(max-width:600px)');
  const [more, setMore] = useState(null); // дело, у которого на телефоне нажали «ещё»
  const [creating, setCreating] = useState(() => Boolean(location.state?.create || sessionStorage.getItem('caseDraft')));
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [state, setState] = useState({ loading: true, error: null, cases: [], totalPages: 1 });

  const load = async (silent = false) => {
    if (silent !== true) setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const data = await clientService.cabinet.getCases({ page, limit: 12, search: query || undefined, archived: archived ? 'true' : undefined });
      setState({ loading: false, error: null, cases: data.cases, totalPages: data.totalPages || 1 });
    } catch (error) {
      setState((current) => ({ ...current, loading: false, error }));
    }
  };
  useEffect(() => { const timer = setTimeout(load, 300); return () => clearTimeout(timer); }, [page, query, archived]); // eslint-disable-line react-hooks/exhaustive-deps

  // Пока идёт разбор, список сам узнаёт о результате
  const analyzing = state.cases.some((item) => item.analysis?.status === 'analyzing');
  useEffect(() => { if (!analyzing) return undefined; const timer = setInterval(() => load(true), 5000); return () => clearInterval(timer); }, [analyzing, page, query, archived]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!form.title.trim()) return;
    setSaving(true);
    try {
      await clientService.cabinet.createCase(form);
      setDialogOpen(false);
      setCreating(false);
      await load();
    } catch (error) {
      toast.error(error.response?.data?.error || t('common.error'));
    } finally { setSaving(false); }
  };
  const archive = async (event, item) => {
    event?.stopPropagation();
    try {
      await clientService.cabinet.archiveCase(item.id, !archived);
      setState((current) => ({ ...current, cases: current.cases.filter((entry) => entry.id !== item.id) }));
      withUndo({ text: t(archived ? 'swipe.fromArchive' : 'swipe.toArchive'), back: t('swipe.undo'), undo: () => clientService.cabinet.archiveCase(item.id, archived).then(() => load(true)).catch(() => toast.error(t('common.error'))) });
    } catch { toast.error(t('common.error')); }
  };

  const openFolderDialog = () => { setForm(EMPTY); setDialogOpen(true); };
  // Дел ещё нет — показываем форму сразу, а не пустой список
  const firstCase = !state.loading && !state.error && !state.cases.length && !query && !archived;

  const formOpen = creating || firstCase;
  const views = formOpen ? [] : [false, true].map((old) => ({ label: t(old ? 'caseStatus.archived' : 'cabinet.cases'), on: archived === old, onClick: () => { setArchived(old); setPage(1); } }));
  const dock = formOpen ? null : { value: query, onChange: (value) => { setQuery(value); setPage(1); }, addLabel: t('cabinet.newCase'), onAdd: () => setCreating(true) };

  return <GlassShell active="/cases" title={t('cabinet.cases')} subtitle={t('cabinet.casesSubtitle')} views={views} dock={dock}>
    <Box sx={{ maxWidth: 1180, mx: 'auto' }}>
      <OfflineAlert online={online} text={t('cabinet.offline')} />
      {formOpen ? <>
        <NewCase onCancel={firstCase ? null : () => setCreating(false)} onFolder={openFolderDialog} />
        {firstCase && <Box sx={{ textAlign: 'center', mt: 2 }}><Button onClick={() => { setCreating(false); setArchived(true); }}>{t('caseStatus.archived')}</Button></Box>}
      </> : <>
      {!isPhone && <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
        <TextField label={t('common.search')} value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} InputProps={{ startAdornment: <Search sx={{ mr: 1 }} /> }} sx={{ flex: 1, minWidth: 220, '& .MuiInputLabel-root, & .MuiInputBase-root': { color: 'var(--text2)' }, '& fieldset': { borderColor: 'var(--border-strong)' } }} />
        <PrimaryButton startIcon={<Add />} onClick={() => setCreating(true)}>{t('cabinet.newCase')}</PrimaryButton>
        <Button variant={archived ? 'contained' : 'outlined'} onClick={() => { setArchived((value) => !value); setPage(1); }}>{t('caseStatus.archived')}</Button>
      </Box>}
      <PageState loading={state.loading} error={state.error} onRetry={load} empty={!state.cases.length} emptyIcon={<FolderShared />} emptyTitle={t(query ? 'ai.nothingFound' : 'cabinet.noCases')} emptySubtitle={query ? '' : t('cabinet.noCasesHint')}>
        {isPhone ? <ul className="aip-list on-thread">
          {state.cases.map((item) => <PhoneItem key={item.id} title={item.title} onOpen={() => navigate(`/cases/${item.id}`)} onMore={() => setMore(item)} swipe={{ label: t(archived ? 'swipe.restore' : 'swipe.archive'), onSwipe: () => archive(null, item) }} note={<>
            {t(`caseStatus.${item.status || 'draft'}`)} · {formatDateTime(item.updatedAt, language)}
            <CaseVerdict analysis={item.analysis} />
          </>} />)}
        </ul> : <Box className="on-thread">
          {state.cases.map((item) => <Box component="article" key={item.id} onClick={() => navigate(`/cases/${item.id}`)} sx={{ ...cabinetCardSx, cursor: 'pointer' }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}><Typography variant="h6">{item.title}</Typography><Box component="span" sx={{ flexShrink: 0, fontSize: 13, color: 'var(--text2)', whiteSpace: 'nowrap', pt: 0.5 }}>{t(`caseStatus.${item.status || 'draft'}`)}</Box></Box>
            <Typography variant="body2" sx={{ color: 'var(--text2)', my: 1, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}>{item.description || t('cabinet.noDescription')}</Typography>
            <CaseVerdict analysis={item.analysis} />
            <Typography variant="caption" sx={{ color: 'var(--text2)' }}>{formatDateTime(item.updatedAt, language)}</Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 2 }}><Button onClick={() => navigate(`/cases/${item.id}`)}>{t('cabinet.open')}</Button><Button color="warning" startIcon={<Archive />} onClick={(event) => archive(event, item)}>{archived ? t('consultations.unarchive') : t('cabinet.archive')}</Button></Box>
          </Box>)}
        </Box>}
        <PagePagination page={page} totalPages={state.totalPages} onChange={setPage} label={t('cabinet.pagination')} />
      </PageState>
      </>}
    </Box>
    {isPhone && <PhoneSheet open={Boolean(more)} onClose={() => setMore(null)} label={more?.title} note={more?.title} rows={more ? [
      { icon: 'folder', label: t('cabinet.open'), onClick: () => navigate(`/cases/${more.id}`) },
      { icon: archived ? 'unarchive' : 'archive', label: t(archived ? 'consultations.unarchive' : 'cabinet.archive'), onClick: () => archive(null, more) },
    ] : []} />}
    <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} fullWidth maxWidth="sm">
      <DialogTitle>{t('cabinet.newCase')}</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 2, pt: '12px !important' }}><TextField autoFocus required label={t('cabinet.caseTitle')} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /><TextField multiline minRows={4} label={t('cabinet.description')} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /><TextField select label={t('cabinet.status')} value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{CASE_EDITABLE_STATUSES.map((status) => <MenuItem key={status} value={status}>{t(`caseStatus.${status}`)}</MenuItem>)}</TextField></DialogContent>
      <DialogActions><Button onClick={() => setDialogOpen(false)}>{t('common.cancel')}</Button><PrimaryButton disabled={saving || !form.title.trim()} onClick={save}>{t('common.save')}</PrimaryButton></DialogActions>
    </Dialog>
  </GlassShell>;
};

export default CasesPage;
