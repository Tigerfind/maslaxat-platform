import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Box, Button, LinearProgress, Typography } from '@mui/material';
import { DownloadOutlined, EditNote } from '../../components/UI/iconSet';
import { toast } from 'react-toastify';
import GlassShell from '../../components/GlassKit/GlassShell';
import AILimitUpsell from '../../components/AILimitUpsell';
import LawSources from '../../components/LawSources';
import { BusyButton, cabinetCardSx, OfflineAlert, PrimaryButton } from '../../components/Client/CabinetUI';
import clientService from '../../services/clientService';
import matterService from '../../services/matterService';
import { autofill, FACT_KEYS, factsOf, learn } from './autofill';
import { useTranslation } from '../../i18n';
import useOnlineStatus from '../../hooks/useOnlineStatus';

const KINDS = ['claim', 'receipt', 'lease', 'complaint', 'lawsuit', 'other'];
const BLANK = /\[([^\]\n]{1,80})\]/g;
export const blanksOf = (body) => [...new Set([...body.matchAll(BLANK)].map((m) => m[1]))];
export const fillBlanks = (body, values) => body.replace(BLANK, (gap, hint) => values[hint]?.trim() || gap);

// Бумага остаётся белой и в тёмной теме: человек видит то, что распечатает
const paperSx = {
  bgcolor: '#fff', color: '#1d1a16', borderRadius: '4px', boxShadow: '0 10px 34px rgba(30,20,10,.16)', maxWidth: 794, mx: 'auto',
  px: { xs: 2.25, sm: 5, md: 8 }, py: { xs: 3, sm: 6 }, fontFamily: '"Times New Roman", Times, serif', fontSize: { xs: 16, sm: 17 }, lineHeight: 1.5, overflowWrap: 'anywhere',
  '& p': { m: 0, mb: '8px' },
  '& input': {
    font: 'inherit', color: '#1d1a16', bgcolor: '#fff3cf', border: 0, borderBottom: '1.5px solid #8a6630', borderRadius: '3px 3px 0 0', px: '5px', py: '3px', maxWidth: '100%', boxSizing: 'border-box',
    '&::placeholder': { color: '#6d5a3b', opacity: 1 },
    '&:not(:placeholder-shown)': { bgcolor: 'transparent', borderBottomColor: '#b9b2a6' },
    '&:focus-visible': { outline: '2px solid #8a6630', outlineOffset: 1 },
    // имя в падеже файла: бронзовый пунктир и короткая вспышка, чтобы смену слова было видно
    '&.in-case': { borderBottom: '1.5px dotted #8a6630', animation: 'caseIn .7s ease-out', '@media (prefers-reduced-motion: reduce)': { animation: 'none' } },
  },
  '@keyframes caseIn': { from: { backgroundColor: '#fff3cf' }, to: { backgroundColor: 'transparent' } },
};

const fieldSx = {
  display: 'block', width: '100%', boxSizing: 'border-box', minHeight: 44, mt: 0.5, px: 1.5, font: 'inherit', fontSize: 16, color: 'var(--text)', bgcolor: 'var(--surface)',
  border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)', '&:focus-visible': { outline: '2px solid var(--accent)', outlineOffset: 1 },
};
const NAME = /^[А-ЯЁ][а-яё]+( [А-ЯЁ][а-яё]+){1,2}$/;
const daysSince = (date) => Math.floor((Date.now() - new Date(date).getTime()) / 864e5);

const barButton = { whiteSpace: 'nowrap', px: { xs: 1, sm: 2.5 }, letterSpacing: 0, fontSize: { xs: 12.5, sm: 14 } };

const lineStyle = (line) => {
  if (line.startsWith('> ')) return [line.slice(2), { marginLeft: 'clamp(0px, 34%, 300px)', marginBottom: 2 }];
  if (line.startsWith('# ')) return [line.slice(2), { textAlign: 'center', fontWeight: 700, textTransform: 'none', margin: '22px 0 18px' }];
  if (line.startsWith('## ')) return [line.slice(3), { textAlign: 'center', fontWeight: 700, marginTop: 14 }];
  if (/^(ПРОШУ|ТРЕБУЮ|ТРЕБУЕМ)\s*:?$/i.test(line)) return [line.toUpperCase(), { textAlign: 'center', fontWeight: 700 }];
  return [line, {}];
};

// Имя на листе стоит так, как встанет в файле («заказчику Азизе Каримовой»); нажали на место — вернулось введённое, его и правят
const Paper = ({ body, values, forms = [], formTitle, onValue }) => {
  const [focused, setFocused] = useState(null);
  let n = -1; // порядковый номер пустого места на листе: в том же порядке сервер отдаёт формы
  return <Box sx={paperSx} data-testid="paper">
    {body.split('\n').filter((line) => line.trim()).map((line, row) => {
      const [text, style] = lineStyle(line.trim());
      // split по скобке с группой: нечётные куски — подсказки пустых мест
      return <p key={`${row}-${line.slice(0, 20)}`} style={style}>{text.split(BLANK).map((part, i) => {
        if (!(i % 2)) return part;
        n += 1;
        const at = n;
        const raw = values[part] || '';
        const form = focused !== at && raw && forms[at];
        const shown = form || raw;
        return <input key={i} aria-label={part} placeholder={part} value={shown} className={form ? 'in-case' : undefined} title={form ? formTitle(raw) : undefined}
          size={Math.min(Math.max((shown || part).length, 6), 44)} onFocus={() => setFocused(at)} onBlur={() => setFocused(null)} onChange={(event) => onValue(part, event.target.value)} />;
      })}</p>;
    })}
  </Box>;
};

// Поля MUI в тёмной теме остаются белыми, поэтому своё
const TextArea = ({ label, onText, ...props }) => <Box component="label" sx={{ display: 'block', color: 'var(--text)' }}>
  <span>{label}</span>
  <Box component="textarea" {...props} onChange={(event) => onText(event.target.value)} sx={{
    display: 'block', width: '100%', boxSizing: 'border-box', mt: 1, p: 2, resize: 'vertical', font: 'inherit', fontSize: 16, lineHeight: 1.6,
    color: 'var(--text)', bgcolor: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)',
    '&::placeholder': { color: 'var(--text3)', opacity: 1 }, '&:focus-visible': { outline: '2px solid var(--accent)', outlineOffset: 1 },
  }} />
</Box>;

const readSaved = (userId, caseId) => {
  try {
    const saved = JSON.parse(sessionStorage.getItem('documentDraft'));
    return saved?.userId === userId && saved.caseId === caseId ? saved : null;
  } catch { return null; }
};

/** «Составить документ»: рассказ → черновик на листе → пробелы заполняются на месте → Word в «Документах». */
const DraftPage = ({ role = 'client' }) => {
  const lawyer = role === 'lawyer';
  const { t } = useTranslation();
  const navigate = useNavigate();
  const online = useOnlineStatus();
  const [params] = useSearchParams();
  const caseId = params.get('case') || null;
  const user = useSelector((state) => state.auth.user);
  const userId = user?.id;
  const [saved] = useState(() => readSaved(userId, caseId));
  const [kind, setKind] = useState(saved?.kind || (KINDS.includes(params.get('kind')) ? params.get('kind') : 'claim'));
  const [story, setStory] = useState(saved?.story || '');
  const [draft, setDraft] = useState(saved?.draft || null);
  const [values, setValues] = useState(saved?.values || {});
  const [caseTitle, setCaseTitle] = useState('');
  const [busy, setBusy] = useState(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [limit, setLimit] = useState(false);
  const [file, setFile] = useState(null); // { id, body }: второй раз тот же текст не сохраняем

  // Текст не пропадёт при переходе или обновлении страницы
  useEffect(() => {
    sessionStorage.setItem('documentDraft', JSON.stringify({ userId, caseId, kind, story, draft, values }));
  }, [userId, caseId, kind, story, draft, values]);
  useEffect(() => {
    if (!caseId) return;
    clientService.cabinet.getCase(caseId).then((r) => setCaseTitle((r.case || r).title)).catch(() => setError(t('draft.caseError')));
  }, [caseId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Свои шаблоны: файл DOCX с пометками пустых мест открывается тем же листом, без ИИ
  const [templates, setTemplates] = useState([]);
  const picker = useRef(null);
  useEffect(() => { clientService.documents.templates().then((rows) => setTemplates(Array.isArray(rows) ? rows : [])).catch(() => {}); }, []);
  const openTemplate = async (doc) => {
    setBusy(doc.id); setError('');
    try {
      const sheet = await clientService.documents.templateSheet(doc.id);
      setDraft({ ...sheet, templateId: doc.id, warnings: [], sources: [], template: true });
      setValues({}); setFile(null); setEditing(false); setKind('other');
      window.scrollTo({ top: 0 });
    } catch (err) { setError(err.response?.data?.error || t('draft.tplError')); } finally { setBusy(null); }
  };
  const addTemplate = async (picked) => {
    if (!picked) return;
    if (!/\.docx$/i.test(picked.name)) { setError(t('draft.tplOnlyDocx')); return; }
    setBusy('upload'); setError('');
    try {
      const doc = await clientService.documents.uploadTemplate(picked);
      setTemplates((rows) => [doc, ...rows]);
      await openTemplate(doc);
    } catch (err) { setError(err.response?.data?.error || t('draft.tplError')); setBusy(null); }
  };
  const dropTemplate = async (doc) => {
    if (!window.confirm(t('draft.tplDeleteAsk', { name: doc.name }))) return;
    try { await clientService.documents.deleteDocument(doc.id); setTemplates((rows) => rows.filter((r) => r.id !== doc.id)); } catch (err) { setError(err.response?.data?.error || t('common.error')); }
  };
  // Дела нужны, чтобы подставить известное и (юристу) отправить лист клиенту; листы — то, что ходит между юристом и клиентом
  const [matters, setMatters] = useState([]);
  const [matterId, setMatterId] = useState('');
  const [sheets, setSheets] = useState([]);
  const [undo, setUndo] = useState(null);
  const loadSheets = () => matterService.sheets().then((rows) => setSheets(Array.isArray(rows) ? rows : [])).catch(() => {});
  useEffect(() => {
    matterService.list().then((rows) => setMatters(Array.isArray(rows) ? rows : [])).catch(() => {});
    loadSheets();
  }, []);
  const matter = matters.find((m) => m.id === matterId);
  // Анкета: паспорт и адрес человек вписывает один раз, дальше они встают в его пустые места. null — сервер её не хранит (нет ключа шифрования)
  const [own, setOwn] = useState(null);
  const [form, setForm] = useState({});
  useEffect(() => { clientService.documents.facts().then((r) => { if (r?.available) { setOwn(r.facts || {}); setForm({ ...r.suggest, ...r.facts }); } }).catch(() => {}); }, []);
  const saveOwn = async (facts, done) => {
    setBusy('facts');
    try {
      const saved = (await clientService.documents.saveFacts(facts)).facts || {};
      setOwn(saved); setForm(saved);
      toast.success(t(done));
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setBusy(null); }
  };
  const openSheet = (sheet) => {
    setDraft({ title: sheet.title, body: sheet.body, sheetId: sheet.id, from: sheet.lawyer, warnings: [], sources: [], template: true });
    setValues(sheet.values || {}); setFile(null); setEditing(false); setUndo(null);
    window.scrollTo({ top: 0 });
  };
  const fillKnown = () => {
    const result = autofill(blanksOf(draft.body), values, factsOf(user, role, matter, own || {}));
    if (!result.added) { toast.info(t('draft.autofillNone')); return; }
    setUndo(values); setValues(result.values);
    toast.success(t('draft.autofillDone', { n: result.added }));
  };
  const sendToClient = async () => {
    setBusy('send');
    try {
      await matterService.sendSheet(matterId, { templateId: draft.templateId, values });
      toast.success(t('draft.sendDone', { name: matter?.client?.name || '' }));
      await loadSheets(); restart();
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setBusy(null); }
  };
  const remindClient = async (sheet) => {
    setBusy(sheet.id);
    try {
      await matterService.remindSheet(sheet.id);
      toast.success(t('draft.remindDone', { name: sheet.client || '' }));
      await loadSheets();
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setBusy(null); }
  };
  const saveBlob = async (document) => {
    const url = URL.createObjectURL(await clientService.documents.downloadDocument(document.id));
    const link = window.document.createElement('a');
    link.href = url; link.download = document.name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const returnSheet = async () => {
    setBusy('download');
    try {
      const document = await matterService.fillSheet(draft.sheetId, values);
      toast.success(t('draft.sheetSent'));
      await saveBlob(document).catch(() => {}); // копия уже лежит в «Документах»
      await loadSheets(); restart();
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setBusy(null); }
  };

  const factLabel = (key) => t(!lawyer && key === 'firm' ? 'draft.fact_firmClient' : `draft.fact_${key}`);
  const factField = (key) => <Box component="label" key={key} sx={{ fontSize: 13, color: 'var(--text2)', gridColumn: { sm: /fullName|ddress|license/.test(key) ? '1 / -1' : 'auto' } }}>
          {factLabel(key)}
          <Box component="input" sx={fieldSx} value={form[key] || ''} maxLength={200} inputMode={key === 'pinfl' || key === 'inn' ? 'numeric' : undefined} autoComplete="off" onChange={(event) => setForm({ ...form, [key]: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); saveOwn(form, 'draft.factsSaved'); } }} />
        </Box>;
  const templateList = <Box sx={{ mb: lawyer ? 0 : 3 }}>
    {!lawyer && sheets.map((sheet) => <div className="thread-item" key={sheet.id}>
      <span><button type="button" className="thread-action" style={{ textAlign: 'left', marginRight: 0 }} onClick={() => openSheet(sheet)}>{t('draft.sheetAsk', { name: sheet.lawyer || '', title: sheet.title })}</button></span>
    </div>)}
    <Typography sx={{ color: 'var(--text)' }}>{t('draft.tplTitle')}</Typography>
    <Typography sx={{ fontSize: 13, color: 'var(--text2)', mb: 0.5 }}>{t('draft.tplHint')}</Typography>
    {templates.map((doc) => <div className="thread-item" key={doc.id}>
      <span><button type="button" className="thread-action" style={{ textAlign: 'left', marginRight: 0 }} disabled={!!busy} onClick={() => openTemplate(doc)}>{doc.name}</button></span>
      <button type="button" className="thread-action danger" style={{ marginRight: 0 }} onClick={() => dropTemplate(doc)}>{t('draft.tplDelete')}</button>
    </div>)}
    <input ref={picker} type="file" hidden accept=".docx" aria-label={t('draft.tplUpload')} onChange={(event) => { addTemplate(event.target.files[0]); event.target.value = ''; }} />
    <BusyButton busy={busy === 'upload'} disabled={!online} onClick={() => picker.current.click()} sx={{ mt: 1, border: '1px solid var(--border-strong)', color: 'var(--text)' }}>{t('draft.tplUpload')}</BusyButton>
    {lawyer && !!sheets.length && <Box sx={{ mt: 4 }}>
      <Typography sx={{ color: 'var(--text)', mb: 0.5 }}>{t('draft.sentTitle')}</Typography>
      {sheets.map((sheet) => <div className="thread-item" key={sheet.id}>
        <span style={{ color: 'var(--text)' }}>{sheet.title}<small style={{ color: 'var(--text2)', fontSize: 13 }}>{sheet.client}</small></span>
        {sheet.status === 'filled' && sheet.documentId
          ? <button type="button" className="thread-action" style={{ marginRight: 0 }} onClick={() => saveBlob({ id: sheet.documentId, name: `${sheet.title}.docx` }).catch(() => toast.error(t('common.error')))}>{t('draft.sentDone')}</button>
          : <><small style={{ color: 'var(--text3)', fontSize: 13 }}>{daysSince(sheet.createdAt) > 0 ? t('draft.sentWaitDays', { n: daysSince(sheet.createdAt) }) : t('draft.sentWait')}{sheet.remindedAt ? t('draft.sentReminded') : ''}</small>
            {/* напомнили меньше суток назад — кнопки нет: сервер всё равно откажет */}
            {!(sheet.remindedAt && daysSince(sheet.remindedAt) < 1) && <button type="button" className="thread-action" style={{ marginRight: 0 }} disabled={busy === sheet.id || !online} onClick={() => remindClient(sheet)}>{t('draft.remind')}</button>}</>}
      </div>)}
    </Box>}
    {own && <Box component="details" className="console-fold padded" sx={{ mt: 4 }}>
      <summary><Typography component="span" sx={{ color: 'var(--text)' }}>{t(lawyer ? 'draft.factsTitleLawyer' : 'draft.factsTitle')}</Typography>{!Object.keys(own).length && <small style={{ color: 'var(--text2)', fontSize: 13, marginLeft: 8 }}>{t('draft.factsEmpty')}</small>}</summary>
      <Typography sx={{ fontSize: 13, color: 'var(--text2)', mb: 1.5, maxWidth: 620 }}>{t(lawyer ? 'draft.factsHintLawyer' : 'draft.factsHint')}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>
        {FACT_KEYS[role].map(factField)}
        {!lawyer && <Box component="details" open={FACT_KEYS.business.some((key) => own[key]) || undefined} sx={{ gridColumn: '1 / -1' }}>
          <Box component="summary" sx={{ minHeight: 44, display: 'flex', alignItems: 'center', cursor: 'pointer', color: 'var(--accent-dark)', fontSize: 14 }}>{t('draft.factsBusiness')}</Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 1.5 }}>{FACT_KEYS.business.map(factField)}</Box>
        </Box>}
        <Box sx={{ gridColumn: '1 / -1', display: 'flex', flexWrap: 'wrap', gap: 1 }}>
          <BusyButton busy={busy === 'facts'} disabled={!online} onClick={() => saveOwn(form, 'draft.factsSaved')} sx={{ border: '1px solid var(--border-strong)', color: 'var(--text)' }}>{t('draft.factsSave')}</BusyButton>
          {!!Object.keys(own).length && <Button onClick={() => window.confirm(t(lawyer ? 'draft.factsClearAskLawyer' : 'draft.factsClearAsk')) && saveOwn({}, 'draft.factsCleared')} sx={{ minHeight: 44, color: 'var(--text2)' }}>{t('draft.factsClear')}</Button>}
        </Box>
      </Box>
    </Box>}
  </Box>;

  const blanks = useMemo(() => (draft ? blanksOf(draft.body) : []), [draft]);
  const left = blanks.filter((hint) => !values[hint]?.trim()).length;
  // Вписал паспорт на листе, а в анкете его нет — предложим запомнить, чтобы в следующий раз не вписывать
  const fresh = useMemo(() => (own ? learn(blanks, values, role, own) : {}), [blanks, values, role, own]);
  const hasName = blanks.some((hint) => NAME.test(values[hint]?.trim() || ''));
  // Падежи считает сервер тем же кодом, что заполняет файл: лист не может показать одно, а файл получить другое
  const [forms, setForms] = useState([]);
  useEffect(() => {
    if (!draft || !hasName || !online) { setForms([]); return undefined; }
    let stale = false;
    const timer = setTimeout(() => clientService.documents.forms({ body: draft.body, values }).then((r) => { if (!stale) setForms(r.forms || []); }).catch(() => {}), 350);
    return () => { stale = true; clearTimeout(timer); };
  }, [draft, values, hasName, online]);

  const compose = async () => {
    setBusy('compose'); setError('');
    try {
      setDraft(await clientService.documents.composeDraft({ kind, story, caseId }));
      setEditing(false);
      window.scrollTo({ top: 0 });
    } catch (err) {
      if (err.response?.data?.upgradeTo) setLimit(true);
      else setError(err.response?.data?.error || t('draft.error'));
    } finally { setBusy(null); }
  };

  const download = async () => {
    setBusy('download');
    try {
      const body = fillBlanks(draft.body, values);
      // Нетронутый свой шаблон заполняется в исходном файле: бланк, шрифты и таблицы остаются
      const make = () => (draft.templateId && !draft.edited
        ? clientService.documents.fillTemplate(draft.templateId, { values, title: draft.title })
        : clientService.documents.saveDraft({ kind, title: draft.title, body: draft.body, values, caseId })); // значения отдельно: сервер ставит имена в падеж по месту
      const document = file?.body === body ? file : { ...await make(), body };
      setFile(document);
      await saveBlob(document);
      toast.success(t('draft.saved'));
    } catch (err) {
      toast.error(err.response?.data?.error || t('common.error'));
    } finally { setBusy(null); }
  };

  const restart = () => { setDraft(null); setValues({}); setFile(null); setEditing(false); setUndo(null); };
  const ready = caseId ? !!caseTitle : story.trim().length > 19;

  return <GlassShell active={lawyer ? '/lawyer/templates' : '/draft'} role={role} title={t(lawyer ? 'nav.templates' : 'draft.title')} subtitle={draft ? t('draft.paperHint') : t(lawyer ? 'draft.tplHint' : 'draft.subtitle')}>
    <Box sx={{ maxWidth: 900, mx: 'auto' }}>
      <OfflineAlert online={online} text={t('cabinet.offline')} />
      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError('')}>{error}</Alert>}

      {busy === 'compose' ? <Box sx={{ ...cabinetCardSx, p: { xs: 3, sm: 5 } }} role="status">
        <Typography variant="h6">{t('draft.working')}</Typography>
        <Typography sx={{ mt: 1, mb: 3, color: 'var(--text2)' }}>{t('draft.workingHint')}</Typography>
        <LinearProgress sx={{ borderRadius: 3, bgcolor: 'var(--border)', '& .MuiLinearProgress-bar': { bgcolor: 'var(--accent)' } }} />
      </Box>

        : !draft && lawyer ? templateList
        : !draft ? <Box component="form" onSubmit={(event) => { event.preventDefault(); if (ready) compose(); }} sx={{ ...cabinetCardSx, p: { xs: 2, sm: 4 } }}>
          <Box component="fieldset" sx={{ border: 0, p: 0, m: 0, mb: 3, minWidth: 0 }}>
            <Typography component="legend" sx={{ mb: 1.25, color: 'var(--text)' }}>{t('draft.kindLabel')}</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, columnGap: 4 }}>
              {KINDS.map((key) => <Box component="label" key={key} sx={{
                display: 'flex', gap: 1.25, alignItems: 'flex-start', py: 1.25, cursor: 'pointer',
                borderBottom: `1px solid ${kind === key ? 'var(--accent)' : 'var(--border)'}`, '&:focus-within': { outline: '2px solid var(--accent)', outlineOffset: 2 },
              }}>
                <input type="radio" name="kind" value={key} checked={kind === key} onChange={() => setKind(key)} style={{ marginTop: 4, accentColor: 'var(--accent)' }} />
                <span><b style={{ fontWeight: 600, color: kind === key ? 'var(--accent-dark)' : 'var(--text)' }}>{t(`draft.kind_${key}`)}</b><br /><span style={{ fontSize: 13, color: 'var(--text2)' }}>{t(`draft.kindHint_${key}`)}</span></span>
              </Box>)}
            </Box>
          </Box>
          {!caseId && templateList}
          {caseTitle && <Typography sx={{ mb: 1.5, color: 'var(--text)' }}>{t('draft.fromCase', { title: caseTitle })}</Typography>}
          <TextArea label={t(caseId ? 'draft.storyExtra' : 'draft.story')} rows={6} maxLength={8000} value={story} onText={setStory} placeholder={t(`draft.example_${kind}`)} />
          <Typography sx={{ fontSize: 13, color: 'var(--text2)', my: 1.5 }}>{t('draft.storyHint')} {t('cases.privacy')}</Typography>
          <PrimaryButton type="submit" disabled={!ready || !online} sx={{ width: { xs: '100%', sm: 'auto' } }}>{t('draft.compose')}</PrimaryButton>
        </Box>

          : <>
            <Box sx={{ ...cabinetCardSx, p: 1.5, mb: 2, position: 'sticky', top: 8, zIndex: 5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
              <Typography sx={{ flex: { xs: '1 0 100%', sm: '1 1 160px' }, color: 'var(--text)' }} aria-live="polite">{left ? t('draft.left', { n: left }) : t(draft.template && !blanks.length ? 'draft.tplNoGaps' : 'draft.allFilled')}</Typography>
              {!draft.sheetId && <Button startIcon={<EditNote />} onClick={() => setEditing((on) => !on)} sx={{ minHeight: 44, flex: { xs: 1, sm: 'none' }, ...barButton }}>{t(editing ? 'draft.toPaper' : 'draft.editText')}</Button>}
              {draft.sheetId
                ? <BusyButton variant="contained" busy={busy === 'download'} disabled={!!left || !online} onClick={returnSheet} sx={{ bgcolor: 'var(--accent)', color: 'var(--on-accent)', flex: { xs: 1, sm: 'none' }, ...barButton }}>{t('draft.sheetSend')}</BusyButton>
                : <BusyButton variant="contained" busy={busy === 'download'} startIcon={<DownloadOutlined />} onClick={download} sx={{ bgcolor: 'var(--accent)', color: 'var(--on-accent)', flex: { xs: 1, sm: 'none' }, ...barButton }}>{t('draft.download')}</BusyButton>}
              {/* Вторая строка: что известно из дела — подставить, юристу — отправить лист клиенту */}
              {!!blanks.length && <Box sx={{ flex: '1 0 100%', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                {!draft.sheetId && !!matters.length && <Box component="select" aria-label={t('draft.matterPick')} value={matterId} onChange={(event) => setMatterId(event.target.value)} sx={{ minHeight: 44, maxWidth: '100%', flex: { xs: '1 0 100%', sm: '0 1 280px' }, px: 1.5, font: 'inherit', fontSize: 16, color: 'var(--text)', bgcolor: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)' }}>
                  <option value="">{t('draft.matterNone')}</option>
                  {matters.map((m) => <option key={m.id} value={m.id}>{(lawyer ? m.client?.name : m.lawyer?.name) || ''} · {m.title}</option>)}
                </Box>}
                <Button onClick={fillKnown} sx={{ minHeight: 44, ...barButton }}>{t(matter ? 'draft.autofill' : 'draft.autofillPlain')}</Button>
                {undo && <Button onClick={() => { setValues(undo); setUndo(null); }} sx={{ minHeight: 44, color: 'var(--text2)', ...barButton }}>{t('draft.autofillUndo')}</Button>}
                {lawyer && draft.templateId && !draft.edited && matter?.status === 'active' && <BusyButton busy={busy === 'send'} disabled={!online} onClick={sendToClient} sx={{ border: '1px solid var(--border-strong)', color: 'var(--text)', ...barButton }}>{t('draft.sendClient', { name: matter.client?.name || '' })}</BusyButton>}
              </Box>}
            </Box>
            {/* Подсказки лежат под панелью, а не в ней: на телефоне закреплённая панель не должна закрывать лист */}
            <Box sx={{ mb: 1 }}>
              {!!Object.keys(fresh).length && <Typography sx={{ mb: 1, fontSize: 13, color: 'var(--text2)' }}>
                {t('draft.factsLearn', { list: Object.keys(fresh).map((key) => factLabel(key).toLowerCase()).join(', ') })}{' '}
                <button type="button" className="thread-action" style={{ marginRight: 0 }} disabled={busy === 'facts'} onClick={() => saveOwn({ ...own, ...fresh }, 'draft.factsSaved')}>{t('draft.factsLearnDo')}</button>
              </Typography>}
              {forms.some(Boolean) && <Typography sx={{ mb: 1, fontSize: 13, color: 'var(--text2)' }}>{t('draft.caseHint')}</Typography>}
              {draft.sheetId && <Typography sx={{ mb: 1, fontSize: 13, color: 'var(--text2)' }}>{t('draft.sheetHint', { name: draft.from || '' })}</Typography>}
              {draft.templateId && draft.edited && <Typography sx={{ mb: 1, fontSize: 13, color: 'var(--text2)' }}>{t('draft.tplEdited')}</Typography>}
            </Box>
            {!!draft.warnings?.length && <Alert severity="warning" sx={{ mb: 2, color: 'var(--text)' }}>{t('draft.warnings', { list: draft.warnings.join(', ') })}</Alert>}
            {editing
              ? <Box sx={cabinetCardSx}>
                <TextArea label={t('draft.editLabel')} rows={22} maxLength={60000} value={draft.body} onText={(body) => setDraft({ ...draft, body, edited: true })} />
                <Typography sx={{ fontSize: 13, color: 'var(--text2)', mt: 1 }}>{t('draft.editHint')}</Typography>
              </Box>
              : <Paper body={draft.body} values={values} forms={forms} formTitle={(name) => t('draft.caseTitle', { name })} onValue={(hint, value) => setValues((current) => ({ ...current, [hint]: value }))} />}
            <Box sx={{ ...cabinetCardSx, mt: 2 }}>
              {!draft.template && <Typography sx={{ color: 'var(--text)', mb: 2 }}>{t('draft.check')}</Typography>}
              {!!draft.sources?.length && <><Typography variant="h6" sx={{ mb: 1 }}>{t('draft.laws')}</Typography><LawSources sources={draft.sources} /></>}
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 2 }}>
                {!lawyer && <Button onClick={() => navigate('/lawyers')} sx={{ minHeight: 44 }}>{t('draft.toLawyer')}</Button>}
                <Button onClick={restart} sx={{ minHeight: 44 }}>{t(draft.template ? 'draft.tplBack' : 'draft.again')}</Button>
              </Box>
            </Box>
          </>}
      <AILimitUpsell open={limit} onClose={() => setLimit(false)} onUpgraded={() => setLimit(false)} />
    </Box>
  </GlassShell>;
};

export default DraftPage;
