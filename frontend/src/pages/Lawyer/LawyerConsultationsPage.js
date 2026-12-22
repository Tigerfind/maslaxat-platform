import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { CircularProgress, Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button } from '@mui/material';
import { CheckOutlined, CloseOutlined, SearchOutlined, PersonOutline } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import api from '../../services/api';
import { canOpenMeeting, launchConsultation } from '../../services/meetingLauncher';
import lawyerService from '../../services/lawyerService';
import GlassShell from '../../components/GlassKit/GlassShell';
import CaseDocuments from '../../components/Consultations/CaseDocuments';
import { isConsultationWritable } from '../../utils/chatMessages';
import ConsultationTimeline from '../../components/Consultations/ConsultationTimeline';
import { tellNews, useNews } from '../../utils/news';
import { nearDate } from '../../utils/nearDate';
import TranscriptLink from '../../components/Call/TranscriptLink';
import { useTranslation } from '../../i18n';

/*
  LAWYER CONSULTATIONS  (/lawyer/consultations)
  Все дела юриста в одном месте: заявки / активные / завершённые / архив.
  Данные: GET /lawyer/consultation-requests?status=all (без изменений бэкенда).
  Действия по статусу: принять/отклонить · начать · чат/видео · документы · завершить.
*/

const glassCard = {
  background: 'transparent', borderTop: '1px solid var(--border)', borderRadius: 0,
};

const LawyerConsultationsPage = () => {
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('all');
  const [acting, setActing] = useState(null);
  const [docsFor, setDocsFor] = useState(null);
  const [acceptFor, setAcceptFor] = useState(null); // заявка, которую принимаем (диалог)
  const [acceptMsg, setAcceptMsg] = useState('');
  const [greeting, setGreeting] = useState('');
  const [rejectFor, setRejectFor] = useState(null); // заявка, которую отклоняем (диалог)
  const [rejectMsg, setRejectMsg] = useState('');
  const [search, setSearch] = useState('');
  const [noteFor, setNoteFor] = useState(null); // id консультации с открытым редактором заметки
  const [noteText, setNoteText] = useState('');
  const [noteSaving, setNoteSaving] = useState(false);
  const [finishFor, setFinishFor] = useState(null);
  const [finishSummary, setFinishSummary] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await lawyerService.consultation.getConsultationRequests('all');
      setItems(Array.isArray(data) ? data : []);
    } catch {
      if (!silent) toast.error(t('lawyerPanel.loadError')); // список не стираем: «заявок нет» вместо сбоя сети — неправда
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { load(); }, [load]);
  useNews(() => load(true));
  // Подтягиваем автоприветствие юриста — им пред-заполним сообщение при принятии.
  useEffect(() => {
    api.get('/lawyer/profile').then((r) => setGreeting(r.data?.profile?.greeting || '')).catch(() => {});
  }, []);

  const TABS = [
    { key: 'all', label: t('lawyerConsult.tabAll') },
    { key: 'pending', label: t('lawyerConsult.tabRequests') },
    { key: 'active', label: t('lawyerConsult.tabActive') },
    { key: 'completed', label: t('lawyerConsult.tabDone') },
    { key: 'archive', label: t('lawyerConsult.tabArchive') },
  ];
  const inTab = (c) => {
    if (tab === 'all') return true;
    if (tab === 'pending') return c.status === 'pending';
    if (tab === 'active') return ['accepted', 'in_progress'].includes(c.status);
    if (tab === 'completed') return c.status === 'completed';
    if (tab === 'archive') return ['rejected', 'cancelled', 'payment_pending'].includes(c.status);
    return true;
  };
  const countOf = (key) => items.filter((c) => {
    if (key === 'all') return true;
    if (key === 'pending') return c.status === 'pending';
    if (key === 'active') return ['accepted', 'in_progress'].includes(c.status);
    if (key === 'completed') return c.status === 'completed';
    if (key === 'archive') return ['rejected', 'cancelled', 'payment_pending'].includes(c.status);
    return false;
  }).length;

  const STATUS_META = {
    pending: { label: t('lawyerConsult.stPending'), c: 'var(--warning)', bg: 'color-mix(in srgb, var(--warning) 14%, transparent)' },
    accepted: { label: t('lawyerConsult.stAccepted'), c: 'var(--info)', bg: 'color-mix(in srgb, var(--info) 14%, transparent)' },
    in_progress: { label: t('lawyerConsult.stInProgress'), c: 'var(--success)', bg: 'color-mix(in srgb, var(--success) 14%, transparent)' },
    completed: { label: t('lawyerConsult.stCompleted'), c: 'var(--success)', bg: 'color-mix(in srgb, var(--success) 14%, transparent)' },
    rejected: { label: t('lawyerConsult.stRejected'), c: 'var(--error)', bg: 'color-mix(in srgb, var(--error) 12%, transparent)' },
    cancelled: { label: t('lawyerConsult.stCancelled'), c: 'var(--error)', bg: 'color-mix(in srgb, var(--error) 12%, transparent)' },
    payment_pending: { label: t('lawyerConsult.stPaymentPending'), c: 'var(--text3)', bg: 'color-mix(in srgb, var(--text3) 12%, transparent)' },
  };

  // Принятие → диалог с приветствием (пред-заполнено автоприветствием юриста).
  const openAccept = (c) => { setAcceptFor(c); setAcceptMsg(greeting || ''); };
  const confirmAccept = async () => {
    const c = acceptFor; if (!c) return;
    setActing(c.id);
    try {
      await lawyerService.consultation.acceptConsultationRequest(c.id, acceptMsg.trim());
      toast.success(t('lawyerPanel.requestAccepted'));
      setAcceptFor(null); setAcceptMsg('');
      await load(true); tellNews();
    } catch { toast.error(t('lawyerPanel.acceptError')); }
    finally { setActing(null); }
  };
  // Отклонение → диалог с готовыми причинами (вместо window.prompt).
  const openReject = (c) => { setRejectFor(c); setRejectMsg(''); };
  const confirmReject = async () => {
    const c = rejectFor; if (!c) return;
    setActing(c.id);
    try {
      await lawyerService.consultation.rejectConsultationRequest(c.id, rejectMsg.trim());
      toast.info(t('lawyerPanel.requestRejected'));
      setRejectFor(null); setRejectMsg('');
      await load(true); tellNews();
    } catch { toast.error(t('lawyerPanel.rejectError')); }
    finally { setActing(null); }
  };
  const start = async (consultation) => {
    setActing(consultation.id);
    try {
      if (consultation.type === 'chat') await lawyerService.consultation.startConsultation(consultation.id);
      await launchConsultation(consultation, navigate);
      tellNews();
    }
    catch (error) { toast.error(error.code === 'POPUP_BLOCKED' ? t('consultations.popupBlocked') : t('lawyerPanel.genericError')); } finally { setActing(null); }
  };
  const finish = async () => {
    if (!finishFor) return;
    if (!finishSummary.trim()) { toast.error(t('lawyerConsult.summaryRequired')); return; }
    setActing(finishFor.id);
    try {
      // встреча уже закончилась — дописываем итог; идёт — завершаем вместе с итогом
      if (finishFor.lawyerEndedAt || finishFor.status === 'completed') await lawyerService.consultation.saveSummary(finishFor.id, finishSummary.trim());
      else await lawyerService.consultation.endConsultation(finishFor.id, finishSummary.trim());
      toast.success(t('trip.summarySent'));
      setFinishFor(null);
      setFinishSummary('');
      await load(true); tellNews();
    } catch { toast.error(t('lawyerPanel.genericError')); } finally { setActing(null); }
  };

  // Поиск по имени клиента и тексту вопроса/проблем.
  const q = search.trim().toLowerCase();
  const matchesSearch = (c) => {
    if (!q) return true;
    const hay = [c.client?.name, c.question, ...(Array.isArray(c.problems) ? c.problems.map((p) => (typeof p === 'string' ? p : p?.text)) : [])]
      .filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  };
  const visible = items.filter(inTab).filter(matchesSearch);

  // Проблемы дела: [{text, categories}] | строки (legacy). Категории — id справочника.
  const problemsOf = (c) => {
    const raw = Array.isArray(c.problems) && c.problems.length ? c.problems : (c.question ? [c.question] : []);
    return raw.map((p) => (typeof p === 'string'
      ? { text: p, categories: [] }
      : { text: p?.text || '', categories: Array.isArray(p?.categories) ? p.categories : (p?.category ? [p.category] : []) }))
      .filter((p) => p.text);
  };
  const catLabel = (id) => { const v = t('specNames.' + id); return (!v || v === 'specNames.' + id) ? id : v; };

  const openNote = (c) => { setNoteFor(c.id); setNoteText(c.lawyerNote || ''); };
  const saveNote = async () => {
    const id = noteFor; if (!id) return;
    setNoteSaving(true);
    try {
      await lawyerService.consultation.saveNote(id, noteText);
      setItems((prev) => prev.map((c) => (c.id === id ? { ...c, lawyerNote: noteText } : c)));
      setNoteFor(null);
      toast.success(t('lawyerConsult.noteSaved'));
    } catch { toast.error(t('lawyerPanel.genericError')); }
    finally { setNoteSaving(false); }
  };

  return (
    <GlassShell active="/lawyer/consultations" title={t('lawyerConsult.title')} subtitle={t('lawyerConsult.subtitle')} role="lawyer">
      <div style={{ maxWidth: 980, margin: '0 auto' }}>
        <div className="word-tabs">
          {TABS.map((tb) => <button key={tb.key} type="button" aria-pressed={tab === tb.key} onClick={() => setTab(tb.key)}>{tb.label}<i>{countOf(tb.key) || ''}</i></button>)}
        </div>

        {/* Поиск по клиенту/вопросу */}
        <div style={{ position: 'relative', marginBottom: 18 }}>
          <SearchOutlined sx={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', fontSize: 19, color: 'var(--text3)' }} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('lawyerConsult.searchPlaceholder')}
            style={{ width: '100%', padding: '11px 14px 11px 42px', borderRadius: 12, border: '1px solid var(--card-brd)', background: 'var(--surface)', color: 'var(--text)', fontFamily: 'inherit', fontSize: 14, boxSizing: 'border-box' }}
          />
        </div>

        {loading ? (
          <div style={{ textAlign: 'center', padding: 60 }}><CircularProgress sx={{ color: 'var(--accent)' }} /></div>
        ) : visible.length === 0 ? (
          <div style={{ ...glassCard, padding: 48, textAlign: 'center', color: 'var(--text3)' }}>
            <PersonOutline sx={{ fontSize: 40, opacity: 0.5, mb: 1 }} />
            <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text2)' }}>{t('lawyerConsult.empty')}</div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
            {visible.map((c) => {
              const isVideo = c.consultationType === 'video';
              const sm = STATUS_META[c.status] || { label: c.status, c: 'var(--text3)', bg: 'var(--border)' };
              const busy = acting === c.id;
              return (
                <details key={c.id} className="console-fold padded" open={['pending', 'accepted', 'in_progress'].includes(c.status)}>
                  <summary>
                    <span className="meet-row"><b>{c.client?.name || t('lawyerPanel.clientFallback')}</b><em><i aria-hidden="true" style={{ background: sm.c }} />{c.lawyerEndedAt && c.status === 'in_progress' ? t('trip.endedLawyer') : sm.label}</em></span>
                    <span className="meet-note">{[c.scheduledStartAt ? nearDate(c.scheduledStartAt, language) : c.preferredDate && nearDate(`${c.preferredDate}T${c.preferredTime || '00:00'}`, language), t(isVideo ? 'lawyerPanel.typeVideo' : 'lawyerPanel.typeChat'), c.price > 0 && `${c.price.toLocaleString('ru-RU')} ${t('lawyerPanel.sum')}`, c.repeatCount > 0 && `${t('lawyerConsult.repeatClient')}: ${c.repeatCount}`].filter(Boolean).join(' · ')}</span>
                  </summary>

                  {problemsOf(c).map((p) => <p key={p.text} className="ask-text">{p.text}{p.categories.length > 0 && <span className="meet-cats"> {p.categories.map(catLabel).join(', ')}</span>}</p>)}
                  {['pending', 'accepted', 'in_progress'].includes(c.status) && !c.lawyerEndedAt && <ConsultationTimeline status={c.status} role="lawyer" />}
                  {c.lawyerSummary && <p className="meet-sum"><b>{t('trip.summary')}</b>{c.lawyerSummary}</p>}

                  {noteFor === c.id ? (
                    <div className="ask-row" style={{ padding: 0 }}><form onSubmit={(e) => { e.preventDefault(); saveNote(); }}>
                      <label htmlFor={`note-${c.id}`}>{t('lawyerConsult.noteAdd')}</label>
                      <textarea id={`note-${c.id}`} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={t('lawyerConsult.notePlaceholder')} rows={3} autoFocus />
                      <button type="submit" className="console-btn primary" disabled={noteSaving}>{t('lawyerConsult.noteSave')}</button>
                      <button type="button" className="thread-action" onClick={() => setNoteFor(null)}>{t('lawyerConsult.cancel')}</button>
                    </form></div>
                  ) : c.lawyerNote && <p className="meet-sum"><b>{t('lawyerConsult.noteAdd')}</b>{c.lawyerNote}</p>}

                  {/* ── Действия ── */}
                  <div className="ask-do">
                    {c.status === 'pending' && <>
                      <button type="button" className="console-btn primary" disabled={busy} onClick={() => openAccept(c)}>{t('lawyerPanel.accept')}</button>
                      <button type="button" className="thread-action" disabled={busy} onClick={() => openReject(c)}>{t('lawyerPanel.reject')}</button>
                    </>}
                    {['accepted', 'in_progress'].includes(c.status) && !c.lawyerEndedAt && canOpenMeeting(c) && (
                      <button type="button" className="console-btn primary" disabled={busy} onClick={() => start(c)}>{t(isVideo ? 'trip.enter' : 'lawyerConsult.openChat')}</button>
                    )}
                    {c.status === 'in_progress' && !c.lawyerEndedAt && <button type="button" className="thread-action" disabled={busy} onClick={() => { setFinishFor(c); setFinishSummary(''); }}>{t('lawyerConsult.finish')}</button>}
                    {((c.status === 'in_progress' && c.lawyerEndedAt) || c.status === 'completed') && <>
                      {!c.lawyerSummary && <button type="button" className="console-btn primary" onClick={() => { setFinishFor(c); setFinishSummary(''); }}>{t('trip.writeSummary')}</button>}
                      <button type="button" className={c.lawyerSummary ? 'console-btn primary' : 'thread-action'} onClick={() => navigate('/lawyer/matters', { state: { consultationId: c.id } })}>{t('trip.lead')}</button>
                    </>}
                    {['accepted', 'in_progress', 'completed'].includes(c.status) && <>
                      {isVideo && c.status !== 'accepted' && <TranscriptLink id={c.id} />}
                      {(isVideo || c.status === 'completed') && <button type="button" className="thread-action" onClick={() => navigate(`/consultations/chat/${c.id}`)}>{t('menu.chat')}</button>}
                      <button type="button" className="thread-action" onClick={() => setDocsFor(c)}>{t('caseDocs.title')}</button>
                    </>}
                    {noteFor !== c.id && <button type="button" className="thread-action" onClick={() => openNote(c)}>{t(c.lawyerNote ? 'lawyerConsult.noteEdit' : 'lawyerConsult.noteAdd')}</button>}
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </div>

      <CaseDocuments
        consultationId={docsFor?.id}
        open={Boolean(docsFor)}
        onClose={() => setDocsFor(null)}
        currentUserId={user?.id}
        readOnly={!isConsultationWritable(docsFor, 'documentsWritable')}
      />

      {/* Принятие заявки + приветствие клиенту */}
      <Dialog open={Boolean(acceptFor)} onClose={() => setAcceptFor(null)} maxWidth="sm" fullWidth PaperProps={{ sx: { m: { xs: 1, sm: 4 }, maxHeight: { xs: 'calc(100dvh - 16px)', sm: 'calc(100% - 64px)' } } }}>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CheckOutlined sx={{ color: 'var(--accent)' }} /> {t('lawyerConsult.acceptTitle')}
        </DialogTitle>
        <DialogContent dividers>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 12 }}>
            {t('lawyerConsult.acceptHint')}{acceptFor?.client?.name ? ` — ${acceptFor.client.name}` : ''}
          </div>
          {acceptFor?.repeatCount > 0 && (
            <div style={{ fontSize: 12.5, color: 'var(--success)', background: 'color-mix(in srgb, var(--success) 12%, transparent)', border: '1px solid color-mix(in srgb, var(--success) 30%, transparent)', borderRadius: 8, padding: '8px 11px', marginBottom: 12 }}>
              ★ {t('lawyerConsult.repeatClientNote', { n: acceptFor.repeatCount })}
            </div>
          )}
          <TextField
            fullWidth multiline minRows={3} value={acceptMsg}
            onChange={(e) => setAcceptMsg(e.target.value)}
            placeholder={t('lawyerConsult.acceptPlaceholder')}
            inputProps={{ maxLength: 2000 }}
          />
        </DialogContent>
        <DialogActions sx={{ p: 2, flexWrap: 'wrap', pb: 'max(16px, env(safe-area-inset-bottom))' }}>
          <Button onClick={() => setAcceptFor(null)} sx={{ textTransform: 'none', color: 'var(--text2)' }}>
            {t('lawyerConsult.cancel')}
          </Button>
          <Button onClick={confirmAccept} disabled={acting === acceptFor?.id} variant="contained"
            sx={{ textTransform: 'none', background: 'var(--accent)', '&:hover': { background: 'var(--accent-dark)' } }}>
            {acting === acceptFor?.id ? <CircularProgress size={16} sx={{ color: 'currentColor' }} /> : t('lawyerConsult.acceptConfirm')}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Отклонение заявки: готовые причины + необязательный комментарий */}
      <Dialog open={Boolean(rejectFor)} onClose={() => setRejectFor(null)} maxWidth="sm" fullWidth PaperProps={{ sx: { m: { xs: 1, sm: 4 }, maxHeight: { xs: 'calc(100dvh - 16px)', sm: 'calc(100% - 64px)' } } }}>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <CloseOutlined sx={{ color: 'var(--error)' }} /> {t('lawyerConsult.rejectTitle')}
        </DialogTitle>
        <DialogContent dividers>
          <div style={{ fontSize: 13, color: 'var(--text2)', marginBottom: 12 }}>{t('lawyerConsult.rejectHint')}</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
            {[t('lawyerConsult.rr1'), t('lawyerConsult.rr2'), t('lawyerConsult.rr3'), t('lawyerConsult.rr4')].map((r) => {
              const on = rejectMsg === r;
              return (
                <button key={r} onClick={() => setRejectMsg(r)} style={{
                  cursor: 'pointer', padding: '8px 13px', borderRadius: 999, fontSize: 12.5, fontFamily: 'inherit',
                  border: `1px solid ${on ? 'var(--accent)' : 'var(--card-brd)'}`,
                  background: on ? 'color-mix(in srgb, var(--accent) 14%, transparent)' : 'transparent',
                  color: on ? 'var(--accent-dark)' : 'var(--text2)', fontWeight: on ? 600 : 400,
                }}>{r}</button>
              );
            })}
          </div>
          <TextField
            fullWidth multiline minRows={2} value={rejectMsg}
            onChange={(e) => setRejectMsg(e.target.value)}
            placeholder={t('lawyerConsult.rejectPlaceholder')}
            inputProps={{ maxLength: 500 }}
          />
        </DialogContent>
        <DialogActions sx={{ p: 2, flexWrap: 'wrap', pb: 'max(16px, env(safe-area-inset-bottom))' }}>
          <Button onClick={() => setRejectFor(null)} sx={{ textTransform: 'none', color: 'var(--text2)' }}>
            {t('lawyerConsult.cancel')}
          </Button>
          <Button onClick={confirmReject} disabled={acting === rejectFor?.id} variant="contained"
            sx={{ textTransform: 'none', background: 'var(--error)', '&:hover': { background: 'color-mix(in srgb, var(--error) 85%, black)' } }}>
            {acting === rejectFor?.id ? <CircularProgress size={16} sx={{ color: 'currentColor' }} /> : t('lawyerConsult.rejectConfirm')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={Boolean(finishFor)} onClose={() => !acting && setFinishFor(null)} maxWidth="sm" fullWidth PaperProps={{ sx: { m: { xs: 1, sm: 4 }, maxHeight: { xs: 'calc(100dvh - 16px)', sm: 'calc(100% - 64px)' } } }}>
        <DialogTitle>{t('trip.summaryAsk')}</DialogTitle>
        <DialogContent dividers>
          <TextField
            autoFocus
            fullWidth
            multiline
            minRows={4}
            helperText={t('trip.summaryHint')}
            aria-label={t('trip.summaryAsk')}
            value={finishSummary}
            onChange={(event) => setFinishSummary(event.target.value)}
            inputProps={{ maxLength: 4000 }}
          />
        </DialogContent>
        <DialogActions sx={{ p: 2, flexWrap: 'wrap', pb: 'max(16px, env(safe-area-inset-bottom))' }}>
          <Button onClick={() => setFinishFor(null)} disabled={Boolean(acting)} sx={{ textTransform: 'none' }}>{t('lawyerConsult.cancel')}</Button>
          <Button onClick={finish} disabled={Boolean(acting) || !finishSummary.trim()} variant="contained" sx={{ textTransform: 'none', background: 'var(--accent)' }}>
            {acting ? <CircularProgress size={16} sx={{ color: 'currentColor' }} /> : t('trip.summarySend')}
          </Button>
        </DialogActions>
      </Dialog>
    </GlassShell>
  );
};

export default LawyerConsultationsPage;
