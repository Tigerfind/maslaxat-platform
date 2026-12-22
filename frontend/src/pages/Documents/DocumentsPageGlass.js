import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box,
  Grid,
  Dialog,
  DialogContent,
  Alert,
  Snackbar,
  CircularProgress,
  Tooltip,
  TextField,
  MenuItem,
  DialogActions,
  Button,
  useMediaQuery,
} from '@mui/material';
import { CloudUploadOutlined, DescriptionOutlined, DownloadOutlined, CloseOutlined, EditNote, GavelOutlined, WarningAmberOutlined, VisibilityOutlined, FolderOutlined, AutoAwesomeOutlined, LightbulbOutlined } from '../../components/UI/iconSet';
import clientService from '../../services/clientService';
import GlassShell from '../../components/GlassKit/GlassShell';
import { withUndo } from '../../components/UI/SwipeRow';
import { PhoneItem, PhoneSheet } from '../../components/GlassKit/PhoneChrome';
import { useTranslation } from '../../i18n';
import ErrorState from '../../components/UI/ErrorState';
import { DOCUMENT_ACCEPT, DOCUMENT_FORMAT_LABEL, DOCUMENT_MAX_BYTES, getPreviewKind, isAllowedDocumentFile, normalizeDocumentFile } from '../../utils/documentFiles';
import { isNative, shareFile } from '../../utils/native';
import AnalysisProgress from '../../components/Client/AnalysisProgress';

/*
  ─────────────────────────────────────────────────────────────
  CLIENT DOCUMENTS  (/documents)
  Ported 1:1 from ClaudeDesign → client/07_DOCUMENTS + 08_DOCUMENT_UPLOAD.
  What it shows / how it works:
   • Grid of glass document cards  ← clientService.documents.getDocuments()
       (icon, status pill, name, type·size·date, AI-score bar, actions)
   • Upload dialog (dropzone, category, ≤10MB PDF/DOC/DOCX, progress)
                                    → clientService.documents.uploadDocument()
   • Per-doc: download (GET /documents/:id/download) · delete dialog → deleteDocument()
              "AI-проверка" dialog (loader → analysis) → checkDocument()
  Chrome (sidebar + topbar + dark toggle + lang + bell) = <GlassShell>.
  ─────────────────────────────────────────────────────────────
*/

const glassCard = {
  background: 'transparent',
  borderTop: '1px solid var(--border)',
  borderRadius: 0,
};

const goldGradientBtn = {
  background: 'var(--accent)',
  color: 'var(--on-accent)',
  border: 'none',
  fontSize: 13,
  fontWeight: 500,
  letterSpacing: 0,
  textTransform: 'none',
  borderRadius: 'var(--radius)',
  cursor: 'pointer',
  fontFamily: 'inherit',
};

const ghostBtn = {
  background: 'transparent',
  color: 'var(--text)',
  border: '1px solid var(--border)',
  fontSize: 13,
  fontWeight: 500,
  borderRadius: 'var(--radius)',
  cursor: 'pointer',
  fontFamily: 'inherit',
};

// value — хранится на сервере, k — ключ перевода для отображения
const DOC_CATEGORIES = [
  { v: 'Договор', k: 'typeContract' },
  { v: 'Доверенность', k: 'typePOA' },
  { v: 'Заявление', k: 'typeStatement' },
  { v: 'Иск', k: 'typeClaim' },
  { v: 'Другое', k: 'typeOther' },
];

// status enum from backend: pending | verified | issues | rejected
const STATUS_MAP = {
  verified: { key: 'docStatusVerified', color: 'var(--success)', bg: 'rgba(122,154,107,0.15)' },
  issues: { key: 'docStatusIssues', color: 'var(--warning)', bg: 'rgba(196,163,90,0.16)' },
  rejected: { key: 'docStatusRejected', color: 'var(--error)', bg: 'rgba(176,112,112,0.16)' },
  pending: { key: 'docStatusPending', color: 'var(--text2)', bg: 'rgba(154,154,154,0.15)' },
};
const statusMeta = (status) => STATUS_MAP[status] || STATUS_MAP.pending;

const scoreColor = (score) =>
  score >= 80 ? 'var(--success)' : score >= 50 ? 'var(--warning)' : 'var(--error)';

const DocumentsPageGlass = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  // State management
  const [documents, setDocuments] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [selectedFile, setSelectedFile] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState(null);
  const [filterCategory, setFilterCategory] = useState(null); // null = все категории
  const [fromLawyerOnly, setFromLawyerOnly] = useState(false);
  const [fromLawyerCount, setFromLawyerCount] = useState(0);
  const [categoryCounts, setCategoryCounts] = useState(null); // с сервера: по всем документам, не по странице
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const isPhone = useMediaQuery('(max-width:600px)');
  const [sheet, setSheet] = useState(null); // на телефоне: 'add' или документ, у которого нажали «ещё»
  const [totalPages, setTotalPages] = useState(1);
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [aiDialogOpen, setAiDialogOpen] = useState(false);
  const [selectedDocument, setSelectedDocument] = useState(null);
  const [aiCheckLoading, setAiCheckLoading] = useState(false);
  const [aiCheckResult, setAiCheckResult] = useState(null);
  const [aiCheckProgress, setAiCheckProgress] = useState({ at: null, progress: null });
  // пока идёт проверка, раз в 2 с спрашиваем этап: окно показывает живой ход, а не крутилку
  useEffect(() => {
    if (!aiCheckLoading || !selectedDocument) return undefined;
    setAiCheckProgress({ at: new Date().toISOString(), progress: null });
    const id = selectedDocument.id;
    const timer = setInterval(() => {
      clientService.documents.checkProgress(id).then((progress) => setAiCheckProgress((p) => ({ ...p, progress }))).catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [aiCheckLoading, selectedDocument]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewKind, setPreviewKind] = useState(null); // 'image' | 'pdf' | 'other'
  const [previewLoading, setPreviewLoading] = useState(false);
  const [caseDialogOpen, setCaseDialogOpen] = useState(false);
  const [cases, setCases] = useState([]);
  const [caseId, setCaseId] = useState('');

  const [snackbar, setSnackbar] = useState({ open: false, message: '', severity: 'success' });

  useEffect(() => () => {
    if (previewUrl) window.URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);

  const fetchDocuments = async () => {
    try {
      setIsLoading(true);
      setLoadError(null);
      const data = await clientService.documents.getDocuments({ page, limit: 12, search: search || undefined, category: filterCategory || undefined, fromLawyer: fromLawyerOnly || undefined });
      setDocuments(data.documents || []);
      setCategoryCounts(data.categoryCounts || null);
      setFromLawyerCount(data.fromLawyerCount ?? (data.documents || []).filter((d) => d.fromLawyer).length);
      setTotalPages(data.totalPages || 1);
    } catch (error) {
      console.error('Error fetching documents:', error);
      setLoadError(error);
      showSnackbar(t('documents.loadError'), 'error');
      setDocuments([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(fetchDocuments, 300);
    return () => clearTimeout(timer);
    // Server-side list controls refresh independently from upload/delete actions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search, filterCategory, fromLawyerOnly]);

  const handleArchive = async (doc) => {
    try {
      await clientService.documents.archive(doc.id, true);
      setDocuments((items) => items.filter((item) => item.id !== doc.id));
      withUndo({ text: t('swipe.toArchive'), back: t('swipe.undo'), undo: () => clientService.documents.archive(doc.id, false).then(fetchDocuments).catch(() => showSnackbar(t('common.error'), 'error')) });
    } catch (error) {
      showSnackbar(error.response?.data?.message || t('common.error'), 'error');
    }
  };

  const openCaseDialog = async (doc) => {
    setSelectedDocument(doc);
    setCaseId(doc.clientCaseId || doc.caseId || '');
    setCaseDialogOpen(true);
    try {
      const data = await clientService.cabinet.getCases({ limit: 100 });
      setCases(data.cases);
    } catch (error) {
      setCaseDialogOpen(false);
      showSnackbar(error.response?.data?.message || t('common.error'), 'error');
    }
  };

  const handleLinkCase = async () => {
    try {
      await clientService.documents.linkCase(selectedDocument.id, caseId || null, selectedDocument.clientCaseId || selectedDocument.caseId || null);
      setCaseDialogOpen(false);
      await fetchDocuments();
    } catch (error) {
      showSnackbar(error.response?.data?.message || t('common.error'), 'error');
    }
  };

  const showSnackbar = (message, severity = 'success') => {
    setSnackbar({ open: true, message, severity });
  };

  const validateAndSetFile = (file) => {
    if (!file) return;
    if (file.size > DOCUMENT_MAX_BYTES) {
      showSnackbar(t('documents.fileTooBig', { size: '10MB' }), 'error');
      return;
    }
    if (!isAllowedDocumentFile(file)) {
      showSnackbar(t('documents.unsupportedFormat', { formats: DOCUMENT_FORMAT_LABEL }), 'error');
      return;
    }
    setSelectedFile(normalizeDocumentFile(file));
  };

  const handleFileSelect = (event) => validateAndSetFile(event.target.files[0]);

  const handleDrop = (event) => {
    event.preventDefault();
    validateAndSetFile(event.dataTransfer.files?.[0]);
  };

  const closeUploadDialog = () => {
    setUploadDialogOpen(false);
    setSelectedFile(null);
    setSelectedCategory(null);
  };

  const handleUploadSubmit = async () => {
    if (!selectedFile) {
      showSnackbar(t('documents.selectFileFirst'), 'error');
      return;
    }

    try {
      setUploadDialogOpen(false);
      setIsUploading(true);
      setUploadProgress(0);

      const progressInterval = setInterval(() => {
        setUploadProgress((prev) => {
          if (prev >= 90) {
            clearInterval(progressInterval);
            return 90;
          }
          return prev + 10;
        });
      }, 200);

      const metadata = {
        name: selectedFile.name,
        type: selectedFile.type,
        size: selectedFile.size,
        category: selectedCategory || undefined,
        uploadDate: new Date().toISOString(),
      };

      await clientService.documents.uploadDocument(selectedFile, metadata);

      clearInterval(progressInterval);
      setUploadProgress(100);

      setTimeout(() => {
        setIsUploading(false);
        setUploadProgress(0);
        setSelectedFile(null);
        setSelectedCategory(null);
        showSnackbar(t('documents.uploadSuccess'), 'success');
        fetchDocuments();
      }, 500);
    } catch (error) {
      console.error('Error uploading document:', error);
      setIsUploading(false);
      setUploadProgress(0);
      showSnackbar(error.response?.data?.message || t('documents.uploadError'), 'error');
    }
  };

  const handleDeleteDocument = async () => {
    if (!selectedDocument) return;
    try {
      await clientService.documents.deleteDocument(selectedDocument.id);
      setDeleteDialogOpen(false);
      setSelectedDocument(null);
      showSnackbar(t('documents.deleteSuccess'), 'success');
      fetchDocuments();
    } catch (error) {
      console.error('Error deleting document:', error);
      showSnackbar(error.response?.data?.message || t('documents.deleteError'), 'error');
    }
  };

  const handleAICheck = async (doc, side) => {
    try {
      setSelectedDocument(doc);
      setAiDialogOpen(true);
      setAiCheckLoading(true);
      setAiCheckResult(null);

      const result = await clientService.documents.checkDocument(doc.id, side);
      setAiCheckResult(result);
      fetchDocuments(); // status/score may update after analysis
    } catch (error) {
      console.error('Error checking document:', error);
      showSnackbar(error.response?.data?.error || t('documents.analyzeError'), 'error');
      setAiDialogOpen(false);
    } finally {
      setAiCheckLoading(false);
    }
  };

  const handleDownload = async (doc) => {
    try {
      const blob = await clientService.documents.downloadDocument(doc.id);
      const url = window.URL.createObjectURL(blob);
      const a = window.document.createElement('a');
      a.href = url;
      a.download = doc.name || 'document';
      window.document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (e) {
      showSnackbar(t('documents.downloadError'), 'error');
    }
  };

  const handlePreview = async (doc) => {
    setPreviewDoc(doc);
    setPreviewOpen(true);
    setPreviewLoading(true);
    setPreviewUrl(null);
    setPreviewKind(null);
    try {
      const blob = await clientService.documents.downloadDocument(doc.id);
      // Тип берём из blob (сервер ставит Content-Type), иначе — по расширению имени
      const kind = getPreviewKind(doc.name, blob.type);
      // в приложении PDF сразу уходит в системный просмотр: внутри страницы WebView его не рисует
      if (kind === 'pdf' && isNative()) { const link = window.URL.createObjectURL(blob); shareFile(link, doc.name || 'document.pdf').catch(() => {}).finally(() => window.URL.revokeObjectURL(link)); setPreviewOpen(false); return; }
      setPreviewKind(kind);
      if (kind === 'image' || kind === 'pdf') {
        setPreviewUrl(window.URL.createObjectURL(blob));
      }
    } catch (e) {
      showSnackbar(t('documents.previewError'), 'error');
      setPreviewKind('other');
    } finally {
      setPreviewLoading(false);
    }
  };

  const closePreview = () => {
    setPreviewOpen(false);
    setPreviewUrl(null);
    setPreviewDoc(null);
    setPreviewKind(null);
  };

  const docScore = (doc) =>
    doc.aiAnalysis?.score ?? doc.aiScore ?? null;

  const fileBadge = (name = '') => {
    const ext = name.split('.').pop();
    return ext && ext !== name ? ext.toUpperCase().slice(0, 4) : 'FILE';
  };

  const formatFileSize = (bytes) => {
    if (!bytes) return '—';
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
  };

  const formatDate = (dateString) => {
    if (!dateString) return '';
    try {
      return new Date(dateString).toLocaleDateString(document.documentElement.lang || 'ru', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return '';
    }
  };

  // ── AI result field mapping (backend keys) ──────────────────
  const aiRisks = aiCheckResult?.risks?.length ? aiCheckResult.risks : aiCheckResult?.issues || [];
  const aiRecs = aiCheckResult?.recommendations?.length
    ? aiCheckResult.recommendations
    : aiCheckResult?.suggestions || [];
  const aiLaws = aiCheckResult?.relevantLaws || [];

  const shown = documents.filter((doc) => !filterCategory || ((doc.category && doc.category.trim()) || 'Другое') === filterCategory);
  const doc = sheet && sheet !== 'add' ? sheet : null;
  const countOf = (v) => (categoryCounts
    ? (v === null ? Object.values(categoryCounts).reduce((a, b) => a + b, 0) : categoryCounts[v] || 0)
    : v === null ? documents.length : documents.filter((d) => ((d.category && d.category.trim()) || 'Другое') === v).length);
  const folders = DOC_CATEGORIES.filter((c) => countOf(c.v) > 0 || filterCategory === c.v);
  // одна папка — выбирать не из чего, список под названием не нужен
  const views = folders.length > 1 || fromLawyerCount > 0 || fromLawyerOnly ? [
    { label: t('documents.title'), count: countOf(null), on: !filterCategory && !fromLawyerOnly, onClick: () => { setFilterCategory(null); setFromLawyerOnly(false); } },
    ...folders.map((c) => ({ label: t('documents.' + c.k), count: countOf(c.v), on: filterCategory === c.v && !fromLawyerOnly, onClick: () => { setFilterCategory(c.v); setFromLawyerOnly(false); } })),
    ...(fromLawyerCount > 0 || fromLawyerOnly ? [{ label: t('documents.fromLawyerOnly'), count: fromLawyerCount, on: fromLawyerOnly, onClick: () => { setFilterCategory(null); setFromLawyerOnly(true); setPage(1); } }] : []),
  ] : [];

  return (
    <GlassShell
      active="/documents"
      title={t('documents.title')}
      subtitle={t('documents.subtitle')}
      views={views}
      dock={{ value: search, onChange: (value) => { setSearch(value); setPage(1); }, addLabel: t('documents.uploadDocument'), onAdd: () => setSheet('add') }}
    >
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        {!isPhone && <>
        <label htmlFor="documents-search" style={{ display: 'block', fontSize: 12, color: 'var(--text3)', marginBottom: 6 }}>{t('common.search')}</label>
        <input id="documents-search" type="search" value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} style={{ width: '100%', minHeight: 44, marginBottom: 16, padding: '10px 14px', border: '1px solid var(--border)', borderRadius: 10, background: 'var(--surface)', color: 'var(--text)' }} />
        {/* Upload CTA */}
        <div className="documents-cta" style={{ display: 'flex', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 10, marginBottom: 22 }}>
          <button
            onClick={() => navigate('/draft')}
            style={{ minHeight: 44, padding: '12px 22px', display: 'inline-flex', alignItems: 'center', gap: 8, borderRadius: 12, border: '1px solid var(--accent)', background: 'transparent', color: 'var(--accent-dark)', font: 'inherit', fontSize: 14, cursor: 'pointer' }}
          >
            <EditNote sx={{ fontSize: 20 }} /> {t('draft.title')}
          </button>
          <button
            onClick={() => setUploadDialogOpen(true)}
            style={{ ...goldGradientBtn, padding: '13px 24px', display: 'inline-flex', alignItems: 'center', gap: 8 }}
          >
            <CloudUploadOutlined sx={{ fontSize: 18 }} /> {t('documents.uploadDocument')}
          </button>
        </div>
        </>}

        {/* Upload progress */}
        {isUploading && (
          <div style={{ ...glassCard, padding: 22, marginBottom: 18 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
              <AutoAwesomeOutlined sx={{ color: 'var(--accent)', fontSize: 28 }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)' }}>
                  {t('documents.uploadModalTitle')}…
                </div>
                <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>
                  {uploadProgress}% · {t('documents.analyzingDoc')}
                </div>
              </div>
            </div>
            <div style={{ height: 6, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}>
              <div style={{ width: `${uploadProgress}%`, height: '100%', background: 'var(--accent)', transition: 'width 0.2s ease' }} />
            </div>
          </div>
        )}

        {/* Фильтр по категориям (папкам) */}
        {!isPhone && !isLoading && (documents.length > 0 || fromLawyerOnly) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20 }}>
            {[{ v: null, k: 'catAll' }, ...DOC_CATEGORIES].map((cat) => {
              const active = filterCategory === cat.v && !(cat.v === null && fromLawyerOnly);
              const count = countOf(cat.v);
              if (cat.v !== null && count === 0) return null; // прячем пустые категории
              return (
                <button
                  key={cat.v || 'all'}
                  aria-pressed={active}
                  onClick={() => { setFilterCategory(cat.v); if (cat.v === null) setFromLawyerOnly(false); }}
                  style={{
                    display: 'inline-flex', alignItems: 'center', gap: 7, padding: '8px 15px', borderRadius: 20,
                    fontSize: 13, fontFamily: 'inherit', cursor: 'pointer', transition: 'all .15s ease',
                    background: active ? 'var(--accent)' : 'var(--card-glass)',
                    color: active ? 'var(--on-accent)' : 'var(--text2)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                    fontWeight: active ? 600 : 400,
                  }}
                >
                  {cat.v === null ? t('documents.catAll') : t('documents.' + cat.k)}
                  <span style={{ fontSize: 11, opacity: 0.85, background: active ? 'rgba(255,255,255,0.22)' : 'var(--border)', padding: '1px 7px', borderRadius: 10 }}>{count}</span>
                </button>
              );
            })}
            {(fromLawyerOnly || fromLawyerCount > 0) && (
              <button type="button" aria-pressed={fromLawyerOnly} onClick={() => { setFromLawyerOnly(!fromLawyerOnly); setPage(1); }}
                style={{ padding: '8px 15px', borderRadius: 20, fontSize: 13, fontFamily: 'inherit', cursor: 'pointer', background: fromLawyerOnly ? 'var(--accent)' : 'var(--card-glass)', color: fromLawyerOnly ? 'var(--on-accent)' : 'var(--text2)', border: `1px solid ${fromLawyerOnly ? 'var(--accent)' : 'var(--border)'}`, fontWeight: fromLawyerOnly ? 600 : 400 }}>
                {t('documents.fromLawyerOnly')}
                <span style={{ marginLeft: 7, fontSize: 11, opacity: 0.85, background: fromLawyerOnly ? 'rgba(255,255,255,0.22)' : 'var(--border)', padding: '1px 7px', borderRadius: 10 }}>{fromLawyerCount}</span>
              </button>
            )}
          </div>
        )}

        {/* Content states */}
        {isLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: 400 }}>
            <CircularProgress sx={{ color: 'var(--accent)' }} size={56} />
          </Box>
        ) : loadError ? (
          <div style={glassCard}><ErrorState error={loadError} onRetry={fetchDocuments} title={t('documents.loadError')} /></div>
        ) : documents.length === 0 ? (
          <div style={{ ...glassCard, textAlign: 'center', padding: '64px 32px' }}>
            <DescriptionOutlined sx={{ fontSize: 72, color: 'var(--border-strong)', mb: 2 }} />
            <div style={{ fontSize: 20, fontWeight: 400, letterSpacing: 0, color: 'var(--text)', marginBottom: 8 }}>
              {t(search ? 'ai.nothingFound' : 'documents.emptyTitle')}
            </div>
            <div style={{ fontSize: 14, color: 'var(--text3)', marginBottom: 24 }}>
              {search ? '' : t('documents.emptySub')}
            </div>
            <button
              onClick={() => setUploadDialogOpen(true)}
              style={{ ...goldGradientBtn, padding: '13px 24px', display: 'inline-flex', alignItems: 'center', gap: 8 }}
            >
              <CloudUploadOutlined sx={{ fontSize: 18 }} /> {t('documents.uploadDocument')}
            </button>
          </div>
        ) : isPhone ? (
          <ul className="aip-list on-thread">
            {shown.map((doc) => {
              const meta = statusMeta(doc.status);
              const score = docScore(doc);
              return (
                <PhoneItem key={doc.id} swipe={{ label: t('swipe.archive'), onSwipe: () => handleArchive(doc) }} title={doc.name} onOpen={() => handlePreview(doc)} onMore={() => setSheet(doc)} note={<>
                  {!doc.lawyerReport && <><em style={{ color: meta.color }}>{t('documents.' + meta.key)}{score !== null && ` ${score}%`}</em> · </>}
                  {[formatDate(doc.createdAt || doc.uploadDate), formatFileSize(doc.size), doc.fromLawyer && t('documents.fromLawyer', { name: doc.fromLawyer }), doc.case?.title || doc.caseTitle].filter(Boolean).join(' · ')}
                </>} />
              );
            })}
          </ul>
        ) : (
          <Grid container spacing={2.25} className="on-thread">
            {shown.map((doc) => {
              const meta = statusMeta(doc.status);
              const score = docScore(doc);
              const docCat = (doc.category && doc.category.trim()) || null;
              return (
                <Grid item xs={12} sm={6} lg={4} key={doc.id}>
                  <div style={{ ...glassCard, padding: 22, height: '100%', display: 'flex', flexDirection: 'column' }}>
                    {/* Header row */}
                    <div style={{ display: 'flex', alignItems: 'flex-start', marginBottom: doc.lawyerReport ? 0 : 12 }}>
                      {!doc.lawyerReport && <span
                        style={{
                          fontSize: 11, letterSpacing: 0, textTransform: 'none',
                          color: meta.color, background: meta.bg, padding: '5px 11px', borderRadius: 'var(--radius)',
                        }}
                      >
                        {t('documents.' + meta.key)}
                      </span>}
                    </div>

                    {/* Name */}
                    <Tooltip title={doc.name}>
                      <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {doc.name}
                      </div>
                    </Tooltip>
                    <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 3 }}>
                      {[doc.type, formatFileSize(doc.size), formatDate(doc.createdAt || doc.uploadDate)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>

                    {/* Category (folder) chip */}
                    {docCat && (
                      <div style={{ marginTop: 10 }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--accent-dark)', background: 'rgba(184,149,110,0.14)', padding: '4px 10px', borderRadius: 20 }}>
                          <FolderOutlined sx={{ fontSize: 14 }} />
                          {(() => { const c = DOC_CATEGORIES.find((x) => x.v === docCat); return c ? t('documents.' + c.k) : docCat; })()}
                        </span>
                      </div>
                    )}
                    {doc.fromLawyer && <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--accent)' }}>{t('documents.fromLawyer', { name: doc.fromLawyer })}{doc.chatId && <> · <button type="button" className="thread-action" style={{ fontSize: 12.5, minHeight: 0, padding: 0 }} onClick={() => navigate(`/consultations/chat/${doc.chatId}`, { state: { draft: t('documents.askDraft', { name: doc.name.replace(/\.[a-z0-9]+$/i, '') }) } })}>{t('documents.askLawyer')}</button></>}</div>}
                    {(doc.case?.title || doc.caseTitle) && <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text3)' }}>{t('cabinet.caseLabel')}: {doc.case?.title || doc.caseTitle}</div>}

                    {/* AI score */}
                    {score !== null && score !== undefined && (
                      <>
                        <div style={{ margin: '18px 0 6px', display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text2)' }}>
                          <span>AI-{t('documents.score')}</span>
                          <span style={{ color: scoreColor(score), fontWeight: 600 }}>{score}%</span>
                        </div>
                        <div style={{ height: 6, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}>
                          <div style={{ width: `${score}%`, height: '100%', background: scoreColor(score) }} />
                        </div>
                      </>
                    )}

                    {/* Actions */}
                    <div className="document-card-actions" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: score !== null ? 18 : 'auto', paddingTop: score !== null ? 0 : 18 }}>
                      {/* отчёт юриста проверять нечем и незачем */}
                      {!doc.lawyerReport && <button
                        onClick={() => handleAICheck(doc)}
                        title={t('documents.aiAnalysis')}
                        style={{
                          // Раньше подпись «AI АНАЛИЗ ДОКУМЕНТА» переносилась на две
                          // строки, кнопка становилась выше квадратных иконок рядом —
                          // и весь ряд выглядел кривым. Короткая подпись в одну строку
                          // и общая высота 44 держат ряд ровным.
                          flex: 1, minWidth: 0, height: 44, background: 'var(--canvas)',
                          border: '1px solid var(--accent)', color: 'var(--text)',
                          fontSize: 12.5, fontWeight: 600, letterSpacing: 0,
                          padding: '0 12px', borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit',
                          display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 7,
                          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                        }}
                      >
                        <AutoAwesomeOutlined sx={{ fontSize: 16, flexShrink: 0 }} />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{t('documents.aiAnalysisShort')}</span>
                      </button>}
                      <span style={{ display: 'flex', flexWrap: 'wrap', gap: '0 18px', flex: '1 1 100%' }}>
                        {[
                          ['documents.openDoc', () => handlePreview(doc)],
                          ['documents.download', () => handleDownload(doc)],
                          ['documents.toCase', () => openCaseDialog(doc)],
                          ['cabinet.archive', () => handleArchive(doc)],
                          ['documents.delete', () => { setSelectedDocument(doc); setDeleteDialogOpen(true); }, 'var(--error)'],
                        ].map(([key, run, color]) => (
                          <button key={key} type="button" className="thread-action" aria-label={`${t(key)}: ${doc.name}`} onClick={run} style={{ margin: 0, fontSize: 14, color }}>{t(key)}</button>
                        ))}
                      </span>
                    </div>
                  </div>
                </Grid>
              );
            })}
          </Grid>
        )}
        {totalPages > 1 && <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 24 }}><button disabled={page <= 1} onClick={() => setPage((x) => x - 1)} style={{ ...ghostBtn, minHeight: 44, padding: '8px 16px' }}>{t('common.previous')}</button><span style={{ padding: 12 }}>{page} / {totalPages}</span><button disabled={page >= totalPages} onClick={() => setPage((x) => x + 1)} style={{ ...ghostBtn, minHeight: 44, padding: '8px 16px' }}>{t('common.next')}</button></div>}
      </div>

      {isPhone && <PhoneSheet open={sheet === 'add'} onClose={() => setSheet(null)} label={t('documents.uploadDocument')} rows={[
        { icon: 'upload', label: t('documents.uploadDocument'), onClick: () => setUploadDialogOpen(true) },
        { icon: 'edit', label: t('draft.title'), onClick: () => navigate('/draft') },
      ]} />}
      {isPhone && <PhoneSheet open={Boolean(doc)} onClose={() => setSheet(null)} label={doc?.name} tiles={doc ? [
        { icon: 'eye', label: t('documents.openDoc'), onClick: () => handlePreview(doc) },
        { icon: 'download', label: t('documents.download'), onClick: () => handleDownload(doc) },
        ...(doc.lawyerReport ? [] : [{ icon: 'spark', label: t('documents.aiAnalysisShort'), onClick: () => handleAICheck(doc) }]),
      ] : []} rows={doc ? [
        doc.chatId && { icon: 'chat', label: t('nav.messages'), onClick: () => navigate(`/consultations/chat/${doc.chatId}`) },
        { icon: 'folder', label: t('documents.toCase'), onClick: () => openCaseDialog(doc) },
        { icon: 'archive', label: t('cabinet.archive'), onClick: () => handleArchive(doc) },
        { icon: 'trash', label: t('documents.delete'), danger: true, onClick: () => { setSelectedDocument(doc); setDeleteDialogOpen(true); } },
      ] : []} note={doc?.name} />}

      {/* ── Upload dialog (07 CTA → 08 layout) ─────────────────── */}
      <Dialog
        open={uploadDialogOpen}
        onClose={closeUploadDialog}
        maxWidth="sm"
        fullWidth
        PaperProps={{ sx: { ...glassCard, backgroundImage: 'none' } }}
      >
        <DialogContent sx={{ p: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
            <div style={{ fontSize: 18, fontWeight: 500, color: 'var(--text)', letterSpacing: 0 }}>
              {t('documents.uploadModalTitle')}
            </div>
            <button type="button" aria-label={t('common.close')} onClick={closeUploadDialog} style={{ background: 'transparent', border: 'none', color: 'var(--text3)', cursor: 'pointer', display: 'flex' }}>
              <CloseOutlined sx={{ fontSize: 22 }} />
            </button>
          </div>

          {/* Category */}
          <div style={{ fontSize: 12, letterSpacing: 0, textTransform: 'none', color: 'var(--text3)', marginBottom: 12 }}>
            {t('documents.docCategory')}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
            {DOC_CATEGORIES.map((cat) => {
              const active = selectedCategory === cat.v;
              return (
                <button
                  key={cat.v}
                  onClick={() => setSelectedCategory(active ? null : cat.v)}
                  style={{
                    fontSize: 13, fontWeight: 500, padding: '9px 16px', borderRadius: 'var(--radius)',
                    cursor: 'pointer', fontFamily: 'inherit',
                    background: active ? 'var(--accent)' : 'transparent',
                    color: active ? 'var(--on-accent)' : 'var(--text2)',
                    border: `1px solid ${active ? 'transparent' : 'var(--border)'}`,
                  }}
                >
                  {t('documents.' + cat.k)}
                </button>
              );
            })}
          </div>

          {/* Dropzone */}
          <label htmlFor="doc-file-input">
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={handleDrop}
              style={{
                ...glassCard, border: '1.5px dashed var(--accent)', padding: '40px 28px',
                textAlign: 'center', marginBottom: 22, cursor: 'pointer', display: 'block',
              }}
            >
              <div style={{ width: 64, height: 64, margin: '0 auto 16px', borderRadius: '50%', background: 'var(--accent-tint, rgba(184,149,110,0.18))', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent)' }}>
                <CloudUploadOutlined sx={{ fontSize: 30 }} />
              </div>
              <div style={{ fontSize: 16, fontWeight: 500, color: 'var(--text)', marginBottom: 6 }}>
                {t('documents.dropHere')}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 20 }}>
                {DOCUMENT_FORMAT_LABEL} · {t('documents.maxTo')} 10 MB
              </div>
              <span style={{ ...goldGradientBtn, padding: '11px 22px', display: 'inline-block' }}>
                {t('documents.chooseFile')}
              </span>
            </div>
          </label>
          <input
            id="doc-file-input"
            accept={DOCUMENT_ACCEPT}
            type="file"
            onChange={handleFileSelect}
            style={{ display: 'none' }}
          />

          {/* Selected file with progress placeholder */}
          {selectedFile && (
            <>
              <div style={{ fontSize: 12, letterSpacing: 0, textTransform: 'none', color: 'var(--text3)', marginBottom: 12 }}>
                {t('documents.fileLabel')} (1)
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, ...glassCard, padding: '14px 16px', marginBottom: 24 }}>
                <span style={{ width: 40, height: 40, borderRadius: 'var(--radius)', background: 'var(--accent-tint, rgba(184,149,110,0.16))', color: 'var(--accent)', fontSize: 11, fontWeight: 700, letterSpacing: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  {fileBadge(selectedFile.name)}
                </span>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 6 }}>
                    <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {selectedFile.name}
                    </span>
                    <span style={{ fontSize: 12, color: 'var(--text3)', flexShrink: 0 }}>{formatFileSize(selectedFile.size)}</span>
                  </div>
                  <div style={{ height: 5, borderRadius: 3, background: 'var(--border)', overflow: 'hidden' }}>
                    <div style={{ width: '100%', height: '100%', background: 'var(--success)' }} />
                  </div>
                </div>
                <button type="button" aria-label={t('documents.removeFile')} onClick={() => setSelectedFile(null)} style={{ background: 'transparent', border: 'none', color: 'var(--text3)', cursor: 'pointer', flexShrink: 0, display: 'flex' }}>
                  <CloseOutlined sx={{ fontSize: 20 }} />
                </button>
              </div>
            </>
          )}

          <button
            onClick={handleUploadSubmit}
            disabled={!selectedFile}
            style={{
              ...goldGradientBtn, width: '100%', padding: 15, fontSize: 14,
              opacity: selectedFile ? 1 : 0.5, cursor: selectedFile ? 'pointer' : 'not-allowed',
            }}
          >
            {t('documents.uploadAndAnalyze')}
          </button>
        </DialogContent>
      </Dialog>

      {/* ── Delete confirmation ────────────────────────────────── */}
      <Dialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
        maxWidth="xs"
        fullWidth
        PaperProps={{ sx: { ...glassCard, backgroundImage: 'none' } }}
      >
        <DialogContent sx={{ p: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div style={{ fontSize: 18, fontWeight: 500, color: 'var(--text)' }}>{t('documents.deleteModalTitle')}?</div>
          </div>
          {selectedDocument && (
            <div style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.6, marginBottom: 24 }}>
              {t('documents.deleteConfirmQ')} «{selectedDocument.name}»? {t('documents.deleteIrreversible')}.
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button
              onClick={() => {
                setDeleteDialogOpen(false);
                setSelectedDocument(null);
              }}
              style={{ ...ghostBtn, padding: '11px 20px' }}
            >
              {t('documents.cancel')}
            </button>
            <button
              onClick={handleDeleteDocument}
              style={{ background: 'var(--error)', color: '#FFFFFF', border: 'none', fontSize: 13, fontWeight: 500, padding: '11px 20px', borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit' }}
            >
              {t('documents.delete')}
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ── AI check dialog ────────────────────────────────────── */}
      <Dialog
        open={aiDialogOpen}
        onClose={() => !aiCheckLoading && setAiDialogOpen(false)}
        maxWidth="md"
        fullWidth
        PaperProps={{ sx: { ...glassCard, backgroundImage: 'none' } }}
      >
        <DialogContent sx={{ p: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <AutoAwesomeOutlined sx={{ color: 'var(--accent)', fontSize: 26 }} />
              <div style={{ fontSize: 18, fontWeight: 500, color: 'var(--text)', letterSpacing: 0 }}>
                {t('documents.aiAnalysis')}
              </div>
            </div>
            {!aiCheckLoading && (
              <button type="button" aria-label={t('common.close')} onClick={() => { setAiDialogOpen(false); setAiCheckResult(null); }} style={{ background: 'transparent', border: 'none', color: 'var(--text3)', cursor: 'pointer', display: 'flex' }}>
                <CloseOutlined sx={{ fontSize: 22 }} />
              </button>
            )}
          </div>

          {aiCheckLoading ? (
            <div style={{ padding: '36px 4px' }}>
              <AnalysisProgress kind="doc" startedAt={aiCheckProgress.at} progress={aiCheckProgress.progress} />
            </div>
          ) : aiCheckResult ? (
            <div className="ai-reveal">
              {/* Summary card */}
              <div style={{ ...glassCard, background: 'var(--canvas)', boxShadow: 'none', padding: 20, marginBottom: 20 }}>
                <div style={{ fontSize: 11, letterSpacing: 0, textTransform: 'none', color: 'var(--text3)', marginBottom: 8 }}>
                  {aiCheckResult.documentType || t('documents.fileLabel')}
                </div>
                <div style={{ fontSize: 16, fontWeight: 500, color: 'var(--text)', marginBottom: 12 }}>
                  {selectedDocument?.name}
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  {aiCheckResult.score !== undefined && aiCheckResult.score !== null && (
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#FFFFFF', background: scoreColor(aiCheckResult.score), padding: '5px 12px', borderRadius: 'var(--radius)' }}>
                      AI-{t('documents.score')}: {aiCheckResult.score}%
                    </span>
                  )}
                  {aiCheckResult.risk && (
                    <span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text2)', border: '1px solid var(--border)', padding: '5px 12px', borderRadius: 'var(--radius)' }}>
                      {t('documents.risk')}: {aiCheckResult.risk}
                    </span>
                  )}
                </div>
              </div>

              {/* Проверка договора с позиции одной стороны */}
              <form onSubmit={(e) => { e.preventDefault(); const side = new FormData(e.currentTarget).get('side').trim(); if (side) handleAICheck(selectedDocument, side); }}
                style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10, marginBottom: 20 }}>
                <label style={{ flex: '1 1 240px', minWidth: 0, fontSize: 13, color: 'var(--text2)' }}>
                  {aiCheckResult.side ? t('cmp.sideChecked', { side: aiCheckResult.side }) : t('cmp.sideAsk')}
                  <input name="side" list="doc-sides" maxLength={60} defaultValue={aiCheckResult.side || ''} placeholder={t('cmp.sideHint')}
                    style={{ display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 44, marginTop: 6, padding: '8px 12px', fontFamily: 'inherit', fontSize: 16, color: 'var(--text)', background: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)' }} />
                  <datalist id="doc-sides">{t('cmp.sideList').split(',').map((x) => <option key={x} value={x.trim()} />)}</datalist>
                </label>
                <button type="submit" style={{ minHeight: 44, padding: '8px 16px', fontFamily: 'inherit', fontSize: 14, color: 'var(--text)', background: 'transparent', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)', cursor: 'pointer' }}>{t('cmp.sideRun')}</button>
              </form>

              {/* Summary */}
              {aiCheckResult.summary && (
                <div style={{ marginBottom: 20 }}>
                  <div style={{ fontSize: 15, fontWeight: 500, color: 'var(--text)', marginBottom: 8 }}>{t('documents.summary')}</div>
                  <div style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.65 }}>{aiCheckResult.summary}</div>
                </div>
              )}

              {/* Risks */}
              {aiRisks.length > 0 && (
                <div style={{ marginBottom: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 500, color: 'var(--error)', marginBottom: 10 }}>
                    <WarningAmberOutlined sx={{ fontSize: 20 }} /> {t('documents.risksTitle')}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {aiRisks.map((risk, i) => (
                      <div key={i} style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.55, padding: '11px 14px', borderRadius: 'var(--radius)', background: 'rgba(176,112,112,0.10)', border: '1px solid rgba(176,112,112,0.25)' }}>
                        {risk}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recommendations */}
              {aiRecs.length > 0 && (
                <div style={{ marginBottom: 20 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 500, color: 'var(--success)', marginBottom: 10 }}>
                    <LightbulbOutlined sx={{ fontSize: 20 }} /> {t('documents.recommendations')}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {aiRecs.map((rec, i) => (
                      <div key={i} style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.55, padding: '11px 14px', borderRadius: 'var(--radius)', background: 'rgba(122,154,107,0.10)', border: '1px solid rgba(122,154,107,0.25)' }}>
                        {rec}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Relevant laws */}
              {aiLaws.length > 0 && (
                <div style={{ marginBottom: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 15, fontWeight: 500, color: 'var(--accent)', marginBottom: 10 }}>
                    <GavelOutlined sx={{ fontSize: 20 }} /> {t('documents.relevantLaws')}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    {aiLaws.map((law, i) => (
                      <span key={i} style={{ fontSize: 12, fontWeight: 500, color: 'var(--accent-dark)', background: 'var(--accent-tint, rgba(184,149,110,0.14))', padding: '6px 12px', borderRadius: 'var(--radius)' }}>
                        {law}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Alert severity="error" sx={{ borderRadius: 'var(--radius)' }}>
              {t('documents.analysisResultError')}
            </Alert>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Preview dialog ─────────────────────────────────────── */}
      <Dialog
        open={previewOpen}
        onClose={closePreview}
        maxWidth="md"
        fullWidth
        PaperProps={{ sx: { borderRadius: '16px', background: 'var(--surface)', backgroundImage: 'none' } }}
      >
        <div style={{ padding: '16px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <VisibilityOutlined sx={{ fontSize: 20, color: 'var(--accent)' }} />
            <span style={{ fontSize: 15, fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {previewDoc?.name}
            </span>
          </div>
          <button type="button" aria-label={t('common.close')} onClick={closePreview} style={{ background: 'transparent', border: 'none', color: 'var(--text3)', cursor: 'pointer', display: 'flex' }}>
            <CloseOutlined sx={{ fontSize: 20 }} />
          </button>
        </div>
        <DialogContent sx={{ p: 0, background: 'var(--canvas)', minHeight: 360, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {previewLoading ? (
            <div style={{ padding: 60 }}><CircularProgress sx={{ color: 'var(--accent)' }} /></div>
          ) : previewKind === 'image' && previewUrl ? (
            <img src={previewUrl} alt={previewDoc?.name} style={{ maxWidth: '100%', maxHeight: '72vh', display: 'block', margin: '0 auto' }} />
          ) : previewKind === 'pdf' && previewUrl ? (
            <div style={{ width: '100%' }}>
              {!isNative() /* WebView в приложении PDF внутри страницы не рисует: открываем системным просмотром */ && <iframe src={previewUrl} title={previewDoc?.name} style={{ width: '100%', height: '62dvh', border: 'none' }} />}
              <div style={isNative() ? { padding: '48px 20px', textAlign: 'center' } : { padding: 12, textAlign: 'center', borderTop: '1px solid var(--border)' }}>
                <a href={previewUrl} title={previewDoc?.name} target="_blank" rel="noopener noreferrer" style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center', padding: '8px 16px', ...(isNative() && { padding: '8px 24px', borderRadius: 22, fontWeight: 600, color: 'var(--on-accent)', background: 'var(--accent)', textDecoration: 'none' }) }}>{t('documents.openPdf')}</a>
                {!isNative() /* в приложении «Открыть» уже даёт «Сохранить в Файлы» */ && <button type="button" onClick={() => previewDoc && handleDownload(previewDoc)} style={{ ...ghostBtn, minHeight: 44, marginLeft: 8, padding: '8px 16px' }}>{t('documents.download')}</button>}
              </div>
            </div>
          ) : (
            <div style={{ padding: '56px 32px', textAlign: 'center' }}>
              <DescriptionOutlined sx={{ fontSize: 48, color: 'var(--text3)', mb: 1.5 }} />
              <div style={{ fontSize: 15, color: 'var(--text2)', marginBottom: 6 }}>{t('documents.previewUnavailable')}</div>
              <div style={{ fontSize: 13, color: 'var(--text3)', marginBottom: 20 }}>{t('documents.previewUnavailableSub')}</div>
              <button
                onClick={() => { if (previewDoc) handleDownload(previewDoc); }}
                style={{
                  background: 'var(--accent)', color: 'var(--on-accent)', border: 'none',
                  fontSize: 12, fontWeight: 600, letterSpacing: 0, textTransform: 'none', padding: '11px 22px',
                  borderRadius: 10, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 8,
                }}
              >
                <DownloadOutlined sx={{ fontSize: 16 }} /> {t('documents.download')}
              </button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Snackbar */}
      <Dialog open={caseDialogOpen} onClose={() => setCaseDialogOpen(false)} fullWidth maxWidth="xs">
        <DialogContent><TextField select fullWidth label={t('cabinet.caseLabel')} value={caseId} onChange={(event) => setCaseId(event.target.value)} sx={{ mt: 1 }}><MenuItem value="">{t('common.noData')}</MenuItem>{cases.map((item) => <MenuItem key={item.id} value={item.id}>{item.title}</MenuItem>)}</TextField></DialogContent>
        <DialogActions><Button onClick={() => setCaseDialogOpen(false)}>{t('common.cancel')}</Button><Button variant="contained" onClick={handleLinkCase}>{t('common.save')}</Button></DialogActions>
      </Dialog>

      <Snackbar
        open={snackbar.open}
        autoHideDuration={4000}
        onClose={() => setSnackbar({ ...snackbar, open: false })}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ bottom: { xs: 'calc(var(--mobile-bottom-nav-height, 64px) + env(safe-area-inset-bottom) + 12px)', md: 24 } }}
      >
        <Alert
          onClose={() => setSnackbar({ ...snackbar, open: false })}
          severity={snackbar.severity}
          sx={{ width: '100%', borderRadius: 'var(--radius)' }}
        >
          {snackbar.message}
        </Alert>
      </Snackbar>
      <style>{`@media(max-width:600px){.documents-cta>button{flex:1 1 100%;justify-content:center}}@media(max-width:360px){.document-card-actions{flex-wrap:wrap}.document-card-actions>button:first-child{flex-basis:100%}.document-card-actions>button:not(:first-child){flex:1;min-width:44px}}`}</style>
    </GlassShell>
  );
};

export default DocumentsPageGlass;
