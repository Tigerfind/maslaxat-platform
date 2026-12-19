import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Drawer, useMediaQuery } from '@mui/material';
import { toast } from 'react-toastify';
import { SendOutlined, StopOutlined, AttachFileOutlined, MicNoneOutlined, DescriptionOutlined, CloseOutlined, GavelOutlined, DeleteOutline } from '../../components/UI/iconSet';
import clientService from '../../services/clientService';
import GlassShell from '../../components/GlassKit/GlassShell';
import AILimitUpsell from '../../components/AILimitUpsell';
import BookingModal from '../../components/BookingModal';
import LawSources from '../../components/LawSources';
import { calcLink, decisionHint } from '../Tools/calcMath';
import AnswerSheet from './AnswerSheet';
import { blocksOf } from './answerBlocks';
import { askPoints, langOf, radarWords, sentencesOf, wantsFiles, caseTitleFrom, looksLikeDispute, shapeAnswer, stripMarkdown } from './aiFormat';
import { specLabel } from '../../utils/specLabel';
import { openStage } from '../../utils/clientStage';
import PathLine from '../../components/Thread/PathLine';
import MarkdownMessage, { lawNumber } from '../../components/MarkdownMessage';
import { useTranslation } from '../../i18n';
import api from '../../services/api';
import Logo, { meetLogo } from '../../components/Brand/Logo';
import Thinking, { Found, Trace } from './Thinking';
import ClarifyForm from './ClarifyForm';
import LiveText from './LiveText';

/*
  ─────────────────────────────────────────────────────────────
  AI LEGAL ASSISTANT  (/ai-chat)
  Ported 1:1 from ClaudeDesign → client/03_AI_CHAT.html.
  Layout: chat panel (left, spans both rows) + conversations (top-right)
          + matched lawyers (bottom-right).
  Data wiring (unchanged):
   • conversations       ← clientService.aiChat.getConversations()
   • history             ← clientService.aiChat.getChatHistory(id)
   • send                → clientService.aiChat.sendMessage(text, id, files)
   • matched lawyers     ← clientService.lawyers.searchLawyers({specialization})
  Chrome (sidebar + topbar + dark toggle + lang + bell) = <GlassShell>.
  ─────────────────────────────────────────────────────────────
*/

const glassPanel = {
  background: 'var(--card-glass)',
  backdropFilter: 'blur(24px) saturate(180%)',
  WebkitBackdropFilter: 'blur(24px) saturate(180%)',
  border: '1px solid var(--card-brd)',
  boxShadow: 'var(--card-shadow)',
  borderRadius: 'var(--radius)',
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
};

const AV_BG = [
  'linear-gradient(135deg,#B8956E,#8B7355)',
  'linear-gradient(135deg,#6A8A9A,#4A6A7A)',
  'linear-gradient(135deg,#7A9A6B,#5A7A4B)',
];

const initialsOf = (name = '') =>
  name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '—';

// Ярлык «ст. N» в тексте ответа раскрывает эту статью под ответом и переводит на неё фокус.
const openLaw = (n, index) => {
  const el = document.querySelector(`[data-msg="${index}"] [data-law="${n}"]`);
  if (!el) return;
  el.closest('.ai-fold')?.setAttribute('open', ''); // статьи свёрнуты в строку «Законы: N»
  el.open = true;
  el.classList.remove('law-cited');
  void el.offsetWidth; // перезапуск подсветки при повторном нажатии
  el.classList.add('law-cited');
  el.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  el.querySelector('summary')?.focus({ preventScroll: true });
};

const AIChatPageGlass = ({ role = 'client' }) => {
  const lawyerMode = role === 'lawyer'; // у юриста тот же ИИ, без записи к юристу и без досье клиента
  const navigate = useNavigate();
  const location = useLocation();
  const autoSentRef = useRef(false);
  const { t, language } = useTranslation();
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const historyRequestRef = useRef(0);
  const isDesktop = useMediaQuery('(min-width:1024px)');
  const isPhone = useMediaQuery('(max-width:600px)');

  const [inputMessage, setInputMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [convSearch, setConvSearch] = useState('');
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [cited, setCited] = useState(null); // какая статья последнего ответа открыта справа по ярлыку
  const [sideTab, setSideTab] = useState('lawyers'); // правая колонка после ответа: юристы или статьи закона
  const [stage, setStage] = useState(null); // этап работы ИИ, если сервер его сообщает
  const inputRef = useRef(null);
  const [find, setFind] = useState(''); // поиск по тексту открытой беседы
  const found = (m) => messages.length <= 6 || !find.trim() || (m.text || '').toLowerCase().includes(find.trim().toLowerCase());
  const stopRef = useRef(null); // обрыв текущего запроса кнопкой «Стоп»
  // текст в поле ввода + фокус и высота под него: «спросить иначе», заготовка ответа на уточнения
  // срок из ответа — в напоминания дела, к которому привязана беседа (за день до даты, в приложении)
  const dossierOf = () => (lawyerMode ? null : conversations.find((c) => c.id === currentConversationId)?.clientCase);
  const remind = (dossier, d) => clientService.cabinet.createDeadline(dossier.id, {
    title: String(d.what || t('ai.cellDeadlines')).slice(0, 200), source: 'ai', dueAt: new Date(`${d.date}T09:00`).toISOString(),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, reminders: [{ intervalMinutes: 1440, channel: 'in_app' }],
  }).then(() => { toast.success(t('ai.remindSet', { title: dossier.title })); }, (e) => { toast.error(e?.response?.data?.error || t('ai.errorMsg')); throw e; });

  // печать одного ответа вместе с его вопросом: метим пару, остальное прячет @media print
  const printOne = (index) => {
    const root = document.documentElement;
    const clean = () => { delete root.dataset.printMsg; document.querySelectorAll('[data-print]').forEach((el) => el.removeAttribute('data-print')); };
    root.dataset.printMsg = '1';
    [messages[index - 1]?.isUser ? index - 1 : index, index].forEach((i) => document.querySelector(`[data-msg="${i}"]`)?.setAttribute('data-print', ''));
    window.addEventListener('afterprint', clean, { once: true });
    window.print();
  };

  const draft = (text) => {
    setInputMessage(text);
    requestAnimationFrame(() => { const el = inputRef.current; if (!el) return; el.focus(); el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 168)}px`; el.setSelectionRange(text.length, text.length); });
  };
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [showLimitUpsell, setShowLimitUpsell] = useState(false);
  const [bookingLawyer, setBookingLawyer] = useState(null);
  const [bookingLoadingCat, setBookingLoadingCat] = useState(null);
  const [matchedLawyers, setMatchedLawyers] = useState([]);
  const [currentCategory, setCurrentCategory] = useState(null);
  const [attachedFiles, setAttachedFiles] = useState([]);
  // Проводник: ИИ предлагает собрать досье из беседы; дальше разговор идёт по этому делу
  const [caseTitle, setCaseTitle] = useState(null);
  const [makingCase, setMakingCase] = useState(false);
  const makeDossier = async (e, title) => {
    e.preventDefault();
    if (!title.trim() || makingCase) return;
    setMakingCase(true);
    try {
      const made = await clientService.cabinet.createCase({ title: title.trim(), conversationId: currentConversationId, status: 'collecting_documents' });
      setConversations((list) => list.map((c) => (c.id === currentConversationId ? { ...c, clientCase: { id: made.id, title: made.title } } : c)));
      setCaseTitle(null);
      openStage('case'); // в меню появляется «Моё дело»
      toast.success(t('path.made'));
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); } finally { setMakingCase(false); }
  };
  const [copiedMessageIndex, setCopiedMessageIndex] = useState(null);
  const [voiceOn, setVoiceOn] = useState(false);
  const [voiceText, setVoiceText] = useState('');
  const [capabilities, setCapabilities] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [historyError, setHistoryError] = useState(null);
  // «Развернуть чат»: на компьютере убирает меню и правую колонку, выбор помнится
  const wideKey = `ai-wide:${role}`;
  const [wideChat, setWideChat] = useState(() => localStorage.getItem(wideKey) === '1');
  const toggleWide = useCallback(() => setWideChat((was) => { localStorage.setItem(wideKey, was ? '0' : '1'); return !was; }), [wideKey]);
  // в широком режиме список бесед выезжает справа и закрывается, как только беседа выбрана
  const [side, setSide] = useState(null); // 'chats' | 'lawyers'
  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === '.') { e.preventDefault(); toggleWide(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleWide]);
  const [online, setOnline] = useState(() => navigator.onLine !== false);

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  useEffect(() => {
    api.get('/system/capabilities').then(({ data }) => setCapabilities(data)).catch(() => setCapabilities(null));
  }, []);

  const handleCopyMessage = (text, index) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedMessageIndex(index);
      setTimeout(() => setCopiedMessageIndex(null), 2000);
    });
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    const last = messages[messages.length - 1];
    // свежий ответ читают с начала: ставим его верх в окно, а не конец длинного листа
    if (last?.fresh) document.querySelector(`[data-msg="${messages.length - 1}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    else scrollToBottom();
  }, [messages.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        setLoadError(null);
        const data = await clientService.aiChat.getConversations();
        if (!alive) return;
        const list = Array.isArray(data) ? data : [];
        setConversations(list);
        // Из дела приходим в его диалог; вопрос с другой страницы всегда начинает новый
        const { conversationId, autoSend } = location.state || {};
        const openId = conversationId || (!autoSend && list[0]?.id);
        if (openId) {
          setIsLoadingHistory(true);
          setCurrentConversationId(openId);
          const history = await clientService.aiChat.getChatHistory(openId);
          if (!alive) return;
          const messagesList = Array.isArray(history) ? history : [];
          setMessages((sent) => [...messagesList, ...sent]); // вопрос, отправленный раньше истории, остаётся
          const lastAi = [...messagesList].reverse().find((m) => !m.isUser && m.category);
          if (lastAi?.category) setCurrentCategory(lastAi.category);
          setIsLoadingHistory(false);
        }
      } catch (error) {
        if (alive) { console.error('Error loading conversations:', error); setLoadError(error); }
      } finally {
        if (alive) setIsLoadingHistory(false);
      }
    })();
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Авто-отправка вопроса, пришедшего с дашборда (QuickAIChat). Один раз за монтирование;
  // чистим history-state, чтобы обновление страницы не отправляло повторно.
  useEffect(() => {
    const auto = location.state?.autoSend;
    if (auto && typeof auto === 'string' && auto.trim() && !autoSentRef.current) {
      autoSentRef.current = true;
      window.history.replaceState({}, '');
      handleSendMessage(auto);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (currentCategory) {
      loadMatchingLawyers(currentCategory);
    }
  }, [currentCategory]);

  const loadConversations = async ({ openFirst = true } = {}) => {
    try {
      setLoadError(null);
      const data = await clientService.aiChat.getConversations();
      setConversations(Array.isArray(data) ? data : []);
      if (openFirst && data.length > 0 && !currentConversationId) {
        loadConversationHistory(data[0].id);
      }
    } catch (error) {
      console.error('Error loading conversations:', error);
      setLoadError(error);
    }
  };

  const loadConversationHistory = async (conversationId) => {
    const requestId = ++historyRequestRef.current;
    setIsLoadingHistory(true);
    setHistoryError(null);
    setCurrentConversationId(conversationId);
    try {
      const history = await clientService.aiChat.getChatHistory(conversationId);
      if (requestId !== historyRequestRef.current) return;
      setMessages(Array.isArray(history) ? history : []);
      const lastAi = [...(Array.isArray(history) ? history : [])].reverse().find((m) => !m.isUser && m.category);
      if (lastAi?.category) {
        setCurrentCategory(lastAi.category);
      }
    } catch (error) {
      if (requestId !== historyRequestRef.current) return;
      console.error('Error loading history:', error);
      setHistoryError(error);
    } finally {
      if (requestId === historyRequestRef.current) setIsLoadingHistory(false);
    }
  };

  const loadMatchingLawyers = async (category) => {
    try {
      const data = await clientService.lawyers.searchLawyers({ specialization: category });
      let lawyers = Array.isArray(data) ? data : (data.lawyers || []);

      if (lawyers.length < 3) {
        const allData = await clientService.lawyers.searchLawyers({ sortBy: 'rating' });
        const allLawyers = Array.isArray(allData) ? allData : (allData.lawyers || []);
        const existingIds = new Set(lawyers.map((l) => l.id));
        const additional = allLawyers.filter((l) => !existingIds.has(l.id));
        lawyers = [...lawyers, ...additional].slice(0, 5);
      }

      setMatchedLawyers(lawyers.map((l) => ({
        id: l.id,
        name: l.name,
        specialization: l.profile?.specialization || l.specialization,
        rating: l.profile?.rating || l.rating || 0,
        reviewsCount: l.profile?.reviewsCount || l.reviewsCount || 0,
        price: l.profile?.price || l.price || 0,
        experience: l.profile?.experience || l.experience || 0,
        location: l.profile?.location || l.location || '',
        avatar: l.avatar,
        isExactMatch: (l.profile?.specialization || l.specialization) === category,
      })));
    } catch (error) {
      console.error('Error loading lawyers:', error);
      setMatchedLawyers([]);
    }
  };

  const deleteConversation = async (c) => {
    if (!window.confirm(t('ai.deleteConfirm', { title: c.title ? stripMarkdown(c.title) : t('ai.newChat') }))) return;
    try {
      await clientService.aiChat.deleteConversation(c.id);
      setConversations((list) => list.filter((x) => x.id !== c.id));
      if (currentConversationId === c.id) startNewConversation();
      toast.success(t('ai.deleted'));
    } catch (err) { toast.error(err.response?.data?.error || t('common.error')); }
  };

  const startNewConversation = () => {
    setCurrentConversationId(null);
    setMessages([]);
    setInputMessage('');
    setCurrentCategory(null);
    setMatchedLawyers([]);
  };

  const addFiles = (list) => {
    const files = Array.from(list || []);
    const validFiles = files.filter((f) => {
      if (!/\.(jpe?g|png|pdf|docx|txt)$/i.test(f.name)) { toast.error(`${f.name}: ${t('ai.fileTypes')}`); return false; }
      if (f.size > 10 * 1024 * 1024) {
        toast.error(`${f.name} ${t('ai.exceeds')} 10MB`);
        return false;
      }
      return true;
    });
    setAttachedFiles((prev) => [...prev, ...validFiles]);
  };
  const handleFileSelect = (event) => { addFiles(event.target.files); event.target.value = ''; };
  const [dropping, setDropping] = useState(false);

  const removeFile = (index) => {
    setAttachedFiles((prev) => prev.filter((_, i) => i !== index));
  };

  // overrideText — для авто-отправки вопроса с дашборда (QuickAIChat). Существующие
  // вызовы передают event (onClick) или ничего — не строка → берём inputMessage.
  const handleSendMessage = async (overrideText) => {
    const baseText = typeof overrideText === 'string' ? overrideText : inputMessage;
    if ((!baseText.trim() && attachedFiles.length === 0) || isLoading) return;

    const fileNames = attachedFiles.map((f) => f.name);
    const msgText = baseText.trim() + (fileNames.length > 0 ? `\n\n📎 ${t('ai.attached')}: ${fileNames.join(', ')}` : '');

    const userMessage = {
      text: msgText,
      isUser: true,
      timestamp: new Date().toISOString(),
      files: fileNames,
    };

    setMessages((prev) => [...prev, userMessage]);
    const sentMessage = baseText;
    const filesToSend = [...attachedFiles];
    setInputMessage('');
    setAttachedFiles([]);
    setIsLoading(true);
    setStage(null);
    if (inputRef.current) inputRef.current.style.height = 'auto';

    stopRef.current = new AbortController();
    const run = { t0: Date.now(), log: [] }; // ход работы: когда сервер сообщил о каждом этапе
    const onStage = (at) => {
      if (at.stage && run.log[run.log.length - 1]?.stage !== at.stage) run.log.push({ stage: at.stage, t: Date.now() });
      if (at.found) run.found = at.found;
      run.drafted = run.drafted || Boolean(at.draft); // черновик уже читали — итог встаёт на его место без повторного появления
      setStage((was) => ({ ...was, ...at, log: [...run.log] }));
    };
    try {
      const response = await clientService.aiChat.sendMessage(sentMessage, currentConversationId, filesToSend, onStage, stopRef.current.signal);

      const aiMessage = {
        text: response.message || response.reply,
        isUser: false,
        timestamp: new Date().toISOString(),
        category: response.category,
        sources: Array.isArray(response.sources) ? response.sources : [],
        savedFiles: response.savedFiles,
        blocks: response.blocks,
        fresh: true, // только что пришёл: ячейки листа появляются по очереди
        trace: run.log.length ? { ...run, end: Date.now() } : undefined,
        // простой ответ печатается словами; ответ с ячейками сразу собирается листом — без подмены текста на лист
        drafted: run.drafted,
        live: !run.drafted && (() => { const b = blocksOf(shapeAnswer(response.message, Array.isArray(response.sources) ? response.sources : []), response.blocks); return !(b.verdict && (b.risks || b.steps || b.clarify || b.deadlines)); })(),
      };

      setMessages((prev) => [...prev, aiMessage]);
      meetLogo(); // ответ пришёл — половины X в логотипе сходятся

      if (response.category) {
        setCurrentCategory(response.category);
      }

      if (response.conversationId && !currentConversationId) {
        setCurrentConversationId(response.conversationId);
        loadConversations({ openFirst: false });
      }
    } catch (error) {
      console.error('Error sending message:', error);
      // Дневной лимит бесплатных AI-запросов исчерпан → показываем красивый апселл,
      // а не сообщение об ошибке. Возвращаем текст в поле ввода, чтобы не потерялся.
      if (error?.code === 'ERR_CANCELED') {
        // «Стоп»: вопрос возвращается в поле — его можно поправить и отправить снова
        setMessages((prev) => prev.filter((m) => m !== userMessage));
        draft(sentMessage);
      } else if (error?.response?.status === 429) {
        setMessages((prev) => prev.filter((m) => m !== userMessage));
        setInputMessage(sentMessage);
        setShowLimitUpsell(true);
      } else {
        setMessages((prev) => [...prev, {
          text: error?.response?.data?.error || t('ai.errorMsg'),
          isUser: false,
          timestamp: new Date().toISOString(),
          isError: true,
          sources: error?.response?.data?.sources, // ИИ недоступен — сервер отдаёт близкие статьи
        }]);
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  // «Записаться к юристу по этой теме» — находим лучшего юриста по категории ответа
  // и открываем окно брони. Если по теме никого нет — ведём в каталог.
  const handleBookByTopic = async (category) => {
    if (!category || bookingLoadingCat) return;
    setBookingLoadingCat(category);
    try {
      const best = await clientService.lawyers.bestFor(category);
      if (best) setBookingLawyer(best);
      else navigate('/lawyers');
    } catch (e) {
      navigate('/lawyers');
    } finally {
      setBookingLoadingCat(null);
    }
  };

  // --- Voice input (Web Speech API when available; graceful fallback) ---
  // «Помогло / Не помогло»: отметка видна сразу; не сохранилась — тихо снимается
  // то же для «Закрепить» (key: 'pinned')
  const rate = async (m, value, key = 'helpful') => {
    const mark = (v) => setMessages((list) => list.map((x) => (x.text === m.text && !x.isUser ? { ...x, [key]: v } : x)));
    mark(value);
    try { await clientService.aiChat.rate(currentConversationId, m.text, { [key]: value }); } catch (e) { mark(m[key]); }
  };

  const VOICE_LOCALE = { ru: 'ru-RU', uz: 'uz-UZ', en: 'en-US' };

  const stopVoice = () => {
    try { recognitionRef.current?.stop(); } catch (e) { /* noop */ }
    setVoiceOn(false);
    setVoiceText('');
  };

  const toggleVoice = () => {
    if (voiceOn) { stopVoice(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      toast.info(t('ai.voiceNotSupported'));
      return;
    }
    const rec = new SR();
    rec.lang = VOICE_LOCALE[language] || 'ru-RU';
    rec.interimResults = true;
    rec.continuous = false;
    // Распознанный текст ДОБАВЛЯЕМ к уже введённому, а не затираем
    const base = inputMessage.trim() ? inputMessage.trim() + ' ' : '';
    rec.onresult = (event) => {
      const transcript = Array.from(event.results).map((r) => r[0].transcript).join('');
      setVoiceText(transcript);
      setInputMessage(base + transcript);
    };
    rec.onend = () => { setVoiceOn(false); setVoiceText(''); };
    rec.onerror = (e) => {
      setVoiceOn(false);
      setVoiceText('');
      if (e?.error === 'not-allowed' || e?.error === 'service-not-allowed') {
        toast.info(t('ai.voiceDenied'));
      }
    };
    recognitionRef.current = rec;
    try { rec.start(); setVoiceOn(true); setVoiceText(''); } catch (e) { setVoiceOn(false); }
  };

  const formatSize = (bytes = 0) => {
    if (bytes < 1024) return `${bytes} Б`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  };

  const isEmpty = messages.length === 0 && !isLoadingHistory;
  const armed = inputMessage.trim().length > 0 || attachedFiles.length > 0;

  // ── Panel placement (2-col grid on desktop, stacked on mobile) ──
  const wide = isDesktop && wideChat;
  // На телефоне и в широком режиме беседы и юристы — выдвижные панели: чат занимает весь экран, «Новый чат» всегда под рукой
  const compact = wide || !isDesktop;
  const containerStyle = isDesktop
    ? { display: 'grid', gridTemplateColumns: wide ? 'minmax(0, 1fr)' : 'minmax(0, 1fr) clamp(232px, 20vw, 300px)', gridTemplateRows: 'auto 1fr', gap: 20, height: '100%', maxWidth: 1320, margin: '0 auto' }
    : { display: 'flex', flexDirection: 'column', gap: 16, height: '100%', maxWidth: 640, margin: '0 auto' };

  const drawerStyle = { display: 'flex', flexDirection: 'column', width: 'min(340px, 100vw)', height: '100%', background: 'var(--surface)' };
  const convStyle = isDesktop
    ? (wide ? drawerStyle : { ...glassPanel, gridColumn: 2, gridRow: 1, maxHeight: 244 })
    : drawerStyle;
  const chatStyle = isDesktop
    ? { ...glassPanel, gridColumn: 1, gridRow: '1 / span 2', minHeight: 0 }
    : { ...glassPanel, minHeight: 0, height: '100%', flex: '1 1 auto' };
  const lawyersStyle = isDesktop
    ? (wide ? drawerStyle : { ...glassPanel, gridColumn: 2, gridRow: 2, minHeight: 0 })
    : drawerStyle;

  // ── Conversations panel ──
  const conversationsPanel = (
    <div style={convStyle}>
      {<div style={{ padding: 18 }}>
        <button
          onClick={startNewConversation}
          className="console-btn"
          style={{ width: '100%', minHeight: 40, justifyContent: 'center' }}
        >
          + {t('ai.newChat')}
        </button>
        {messages.length > 0 && (
          <button type="button" className="thread-action" style={{ display: 'block', margin: '10px auto 0' }} onClick={() => { delete document.documentElement.dataset.printMsg; window.print(); }}>{t('ai.savePdf')}</button>
        )}
        {conversations.length > 3 && (
          <input
            value={convSearch}
            onChange={(e) => setConvSearch(e.target.value)}
            placeholder={t('ai.searchConversations')}
            style={{
              width: '100%', marginTop: 12, padding: '9px 12px', fontSize: 13, boxSizing: 'border-box',
              borderRadius: 'var(--radius)', border: '1px solid var(--border)', background: 'var(--canvas)',
              color: 'var(--text)', fontFamily: 'inherit',
            }}
          />
        )}
      </div>}
      {<div style={{ flex: 1, overflowY: 'auto', padding: '0 12px 12px' }}>
        {loadError ? (
          <div role="alert" style={{ textAlign: 'center', padding: 12, color: 'var(--error)', fontSize: 12.5 }}>{t('ai.loadError')}<button type="button" onClick={() => loadConversations({ openFirst: false })} style={{ display: 'block', margin: '10px auto 0', border: '1px solid var(--border)', background: 'transparent', color: 'var(--text)', borderRadius: 8, padding: '7px 12px' }}>{t('common.retry')}</button></div>
        ) : conversations.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '20px 8px', color: 'var(--text3)', fontSize: 12.5 }}>
            {t('ai.noConversations')}
          </div>
        ) : (
          (() => {
            const q = convSearch.trim().toLowerCase();
            const filtered = q
              ? conversations.filter((c) => `${c.title || ''} ${c.category || ''}`.toLowerCase().includes(q))
              : conversations;
            if (filtered.length === 0) {
              return <div style={{ textAlign: 'center', padding: '16px 8px', color: 'var(--text3)', fontSize: 12.5 }}>{t('ai.nothingFound')}</div>;
            }
            return filtered.map((c) => {
            const active = currentConversationId === c.id;
            return (
              <div key={c.id} className="ai-conv" style={{ display: 'flex', alignItems: 'center', marginBottom: 4 }}>
              <button type="button"
                onClick={() => loadConversationHistory(c.id)}
                style={{
                  flex: 1, minWidth: 0, minHeight: 44, padding: '10px 12px', borderRadius: 'var(--radius)', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                  background: active ? 'var(--canvas)' : 'transparent',
                  border: 0, borderLeft: active ? '3px solid var(--accent)' : '3px solid transparent',
                  transition: 'background 0.2s',
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {c.title ? stripMarkdown(c.title) : t('ai.newChat')}
                </div>
                <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 3 }}>
                  {c.clientCase ? `${t('path.dossierShort')} · ` : ''}{new Date(c.updatedAt || c.createdAt).toLocaleDateString(document.documentElement.lang || 'ru', { day: 'numeric', month: 'long' })}
                </div>
              </button>
              <button type="button" className="ai-conv-del" onClick={() => deleteConversation(c)} aria-label={t('ai.deleteChat')} title={t('ai.deleteChat')}
                style={{ flex: '0 0 44px', height: 44, border: 0, background: 'transparent', color: 'var(--text3)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--radius)' }}>
                <DeleteOutline sx={{ fontSize: 18 }} />
              </button>
              </div>
            );
            });
          })()
        )}
      </div>}
    </div>
  );

  // Пока ответ пишется, на большом экране найденные статьи стоят справа: закон и черновик видны одновременно.
  // После ответа они остаются там же вкладкой рядом с юристами — к тексту статьи можно вернуться, не листая ленту.
  const lawsLive = !compact && isLoading && stage?.sources?.length > 0;
  const lastLaws = (!compact && [...messages].reverse().find((m) => !m.isUser && !m.isError)?.sources?.filter((x) => x.text && !x.missing)) || [];
  // Ярлык «ст. N» в последнем ответе на большом экране открывает статью справа, рядом с текстом; иначе — в блоке законов под ответом.
  const citeTo = (n, index) => {
    const at = lastLaws.findIndex((x) => lawNumber(x.ref) === n);
    if (at < 0 || messages.slice(index + 1).some((m) => !m.isUser && !m.isError)) return openLaw(n, index);
    setSideTab('laws');
    setCited({ at, of: messages.length, n: (cited?.n || 0) + 1 }); // of — к какому ответу относится, n — повторное нажатие снова открывает
  };
  const sideTabs = !lawyerMode && !lawsLive && lastLaws.length > 0 && (
    <div className="console-tabs" style={{ margin: 0, padding: '6px 12px 0', borderBottom: '1px solid var(--border)' }}>
      {[['lawyers', t('ai.matchedLawyers')], ['laws', t('ai.lawsCount', { n: lastLaws.length })]].map(([k, label]) => (
        <button key={k} type="button" className="console-tab" aria-pressed={sideTab === k} onClick={() => setSideTab(k)}>{label}</button>
      ))}
    </div>
  );
  const lawsShown = lawsLive ? stage.sources : (lastLaws.length > 0 && (lawyerMode || sideTab === 'laws') ? lastLaws : null);
  const lawsPanel = lawsShown && (
    <div className="ai-laws-live" style={{ ...glassPanel, gridColumn: 2, gridRow: 2, minHeight: 0 }}>
      {sideTabs || (
        <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border)' }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{t('ai.lawsTitle')}</div>
          <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 3 }}>{lawsLive ? t('ai.foundLaws', { n: lawsShown.length }) : t('ai.lawsCount', { n: lawsShown.length })}</div>
        </div>
      )}
      <div style={{ flex: 1, overflowY: 'auto', padding: '14px 20px' }}><Found key={lawsLive ? 'live' : `${messages.length}:${cited?.n}`} sources={lawsShown} openAt={!lawsLive && cited?.of === messages.length ? cited.at : null} /></div>
    </div>
  );

  // ── Matched lawyers panel ──
  const lawyersPanel = (
    <div style={lawyersStyle}>
      {<>
      {sideTabs}
      <div style={{ padding: '18px 20px', borderBottom: '1px solid var(--border)' }}>
        {!sideTabs && <div style={{ fontSize: 13, fontWeight: 600, letterSpacing: 0, textTransform: 'none', color: 'var(--text)' }}>
          {t('ai.matchedLawyers')}
        </div>}
        <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 3 }}>
          {currentCategory ? `${t('ai.topicPrefix')} «${specLabel(t, currentCategory)}»` : t('ai.askToMatch')}
        </div>
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: 14 }}>
        {matchedLawyers.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '24px 10px', color: 'var(--text3)', fontSize: 12.5, lineHeight: 1.5 }}>
            {t('ai.lawyersHint')}
          </div>
        ) : (
          matchedLawyers.map((m, i) => (
            <div
              key={m.id}
              style={{
                border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: 14,
                marginBottom: 12, transition: 'all .2s',
              }}
            >
              {m.isExactMatch && (
                <div style={{ fontSize: 10, letterSpacing: 0, textTransform: 'none', color: '#7A9A6B', marginBottom: 8 }}>
                  {t('ai.recommended')}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center', gap: 11 }}>
                <div style={{
                  width: 40, height: 40, borderRadius: '50%', background: AV_BG[i % AV_BG.length],
                  display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF', fontSize: 14, flexShrink: 0,
                }}>
                  {initialsOf(m.name)}
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {m.name}
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--accent)' }}>
                    ★ {m.rating || '—'}{m.experience ? ` · ${m.experience} ${t('ai.years')}` : ''}
                  </div>
                </div>
              </div>
              <button
                onClick={() => navigate(`/lawyers/${m.id}`)}
                style={{
                  width: '100%', marginTop: 12, background: 'var(--canvas)', border: '1px solid var(--accent)',
                  color: 'var(--text)', fontSize: 12, fontWeight: 500, letterSpacing: 0, textTransform: 'none',
                  padding: 9, borderRadius: 'var(--radius)', cursor: 'pointer', fontFamily: 'inherit',
                }}
              >
                {t('ai.book')}
              </button>
            </div>
          ))
        )}
      </div>
      </>}
    </div>
  );

  // ── Chat panel ──
  const chatPanel = (
    <div className={wide ? 'ai-chat ai-wide' : 'ai-chat'} style={chatStyle}>
      {(compact || isDesktop) && (
        <div className="ai-bar">
          {compact && <button type="button" className="ai-act" aria-expanded={side === 'chats'} onClick={() => setSide('chats')}>{t(isPhone ? 'ai.chatsShort' : 'ai.history')} ({conversations.length})</button>}
          {compact && !lawyerMode && matchedLawyers.length > 0 && <button type="button" className="ai-act" aria-expanded={side === 'lawyers'} onClick={() => setSide('lawyers')}>{t(isPhone ? 'ai.lawyersShort' : 'ai.matchedLawyers')} ({matchedLawyers.length})</button>}
          {compact && <button type="button" className="ai-act" onClick={startNewConversation}>+ {t('ai.newChat')}</button>}
          {isDesktop && <button type="button" className="ai-act" aria-pressed={wide} onClick={toggleWide} title="Ctrl/⌘ + .">{t(wide ? 'ai.narrow' : 'ai.widen')}</button>}
        </div>
      )}
      {/* Messages */}
      <div className="ai-message-region print-sheet" style={{ flex: 1, overflowY: 'auto', padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* шапка листа при сохранении беседы в PDF */}
        <p className="print-only" style={{ margin: 0, fontSize: 12 }}>eMaslaXat · {t('ai.title')} · {new Date().toLocaleDateString(document.documentElement.lang || 'ru')} · {t('ai.cautionText')}</p>
        {capabilities?.ai === false && (
          <div role="status" style={{ padding: '12px 14px', borderRadius: 10, background: 'rgba(196,163,90,0.14)', color: 'var(--text2)', fontSize: 13 }}>
            {t('ai.serviceUnavailable')}
          </div>
        )}
        {!online && <div role="status" style={{ padding: '12px 14px', borderRadius: 10, background: 'rgba(176,112,112,0.10)', color: 'var(--error)', fontSize: 13 }}>{t('ai.offline')}</div>}
        {isEmpty && (
          <div style={{ textAlign: 'center', marginBottom: 6, marginTop: 'auto' }}>
            <Logo markOnly height={40} style={{ margin: '0 auto 14px' }} />
            <div style={{ fontSize: 16, fontWeight: 500, color: 'var(--text)', marginBottom: 4 }}>{t('ai.assistantTitle')}</div>
            <div style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.5 }}>
              {t('ai.welcomeSub')}
            </div>
            {/* примеры простыми словами: нажатие кладёт вопрос в поле, его можно поправить под себя — попытка не тратится */}
            <ul className="ai-examples">
              {t(lawyerMode ? 'ai.examplesLawyer' : 'ai.examples').map((q) => (
                <li key={q}><button type="button" onClick={() => draft(q)}>{q}</button></li>
              ))}
            </ul>
          </div>
        )}

        {isLoadingHistory && (
          <div style={{ margin: 'auto', color: 'var(--text3)', fontSize: 13 }}>{t('common.loading')}</div>
        )}
        {historyError && !isLoadingHistory && (
          <div role="alert" style={{ margin: 'auto', textAlign: 'center', color: 'var(--error)', fontSize: 13 }}>{t('ai.historyError')}<button type="button" onClick={() => loadConversationHistory(currentConversationId)} style={{ display: 'block', margin: '12px auto 0', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--surface)', padding: '8px 14px' }}>{t('common.retry')}</button></div>
        )}

        {/* Закреплённые ответы: строка сверху ведёт к ответу, чтобы не искать его в длинной беседе */}
        {(messages.some((m) => m.pinned) || messages.length > 6) && (
          <div className="ai-pins">
            {messages.length > 6 && (
              <label>
                <input
                  type="search"
                  value={find}
                  placeholder={t('ai.findInChat')}
                  onChange={(e) => {
                    setFind(e.target.value);
                    const q = e.target.value.trim().toLowerCase();
                    const at = q ? messages.findIndex((m) => (m.text || '').toLowerCase().includes(q)) : -1;
                    if (at >= 0) document.querySelector(`[data-msg="${at}"]`)?.scrollIntoView({ block: 'center' });
                  }}
                />
                {find.trim() && <span role="status">{t('ai.findCount', { n: messages.filter(found).length })}</span>}
              </label>
            )}
            {messages.map((m, index) => m.pinned && (
              <button key={index} type="button" onClick={() => document.querySelector(`[data-msg="${index}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
                {sentencesOf(stripMarkdown(m.text))[0]}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, index) => {
          const sources = Array.isArray(m.sources) ? m.sources : [];
          return (
          m.isUser ? (
            <div key={index} data-msg={index} style={{ alignSelf: 'flex-end', maxWidth: '70%', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 7, opacity: found(m) ? 1 : 0.3 }}>
              {m.files && m.files.length > 0 && m.files.map((fn, fi) => (
                <div key={fi} style={{
                  display: 'flex', alignItems: 'center', gap: 9,
                  background: 'color-mix(in srgb, var(--accent) 82%, #FFFFFF)', color: '#FFFFFF',
                  borderRadius: 12, padding: '9px 13px 9px 10px',
                }}>
                  <span style={{ width: 28, height: 28, flexShrink: 0, borderRadius: 6, background: 'rgba(255,255,255,0.22)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <DescriptionOutlined sx={{ fontSize: 16 }} />
                  </span>
                  <div style={{ fontSize: 12.5, fontWeight: 500 }}>{fn}</div>
                </div>
              ))}
              <div style={{ background: 'var(--accent)', color: '#FFFFFF', padding: '13px 17px', borderRadius: '12px 12px 4px 12px', fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {m.files?.length ? m.text.split('\n\n📎 ')[0] : m.text.replace('\n\n📎 ', '\n\n')}
              </div>
            </div>
          ) : (
            <div key={index} data-msg={index} className="ai-msg" style={{ alignSelf: 'flex-start', width: '100%', maxWidth: 800, display: 'flex', gap: 10, opacity: found(m) ? 1 : 0.3 }}>
              <span className="ai-av" aria-hidden="true" style={{ flexShrink: 0, marginTop: 14 }}><Logo markOnly height={22} /></span>
              <div
                className="ai-reveal"
                style={{
                  flex: 1, minWidth: 0,
                  // ответ читается как страница: коробка остаётся только у ошибки
                  ...(m.isError
                    ? { background: 'rgba(176,112,112,0.08)', border: '1px solid rgba(176,112,112,0.35)', borderRadius: '4px 14px 14px 14px', padding: '15px 17px' }
                    : { padding: '12px 0 0' }),
                }}
              >
                {m.category && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'color-mix(in srgb, var(--accent) 14%, transparent)', borderRadius: 20, padding: '4px 11px', marginBottom: 11 }}>
                    <span style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--accent)' }} />
                    <span style={{ fontSize: 10, letterSpacing: 0, textTransform: 'none', color: 'var(--accent-dark)', fontWeight: 600 }}>{specLabel(t, m.category)}</span>
                  </div>
                )}
                {m.isError ? (
                  <div style={{ fontSize: 14, lineHeight: 1.6, color: 'var(--error)', whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                    {m.text}
                    {index === messages.length - 1 && messages[index - 1]?.isUser && !isLoading && (
                      <button
                        type="button" className="console-btn" style={{ display: 'flex', marginTop: 12 }}
                        // вопрос не пропал: убираем неудачную пару и отправляем его заново
                        onClick={() => { const q = messages[index - 1].text.split('\n\n📎')[0]; setMessages((list) => list.slice(0, -2)); handleSendMessage(q); }}
                      >{t('common.retry')}</button>
                    )}
                  </div>
                ) : (
                  <div className={m.fresh && !m.drafted ? 'ai-answer ai-fresh' : 'ai-answer'} style={{ fontSize: 16, lineHeight: 1.6, color: 'var(--text)', wordBreak: 'break-word' }}>
                    {/* у свежего ответа ход работы свой, у ответа из истории — сохранённый сервером */}
                    {(m.trace || m.blocks?.trace) && <Trace trace={m.trace || m.blocks.trace} />}
                    {(() => {
                      const shaped = shapeAnswer(m.text, sources);
                      const props = { text: radarWords(shaped, t('ai.radar')), cites: sources.filter((x) => !x.missing).map((x) => lawNumber(x.ref)).filter(Boolean), onCite: (n) => citeTo(n, index) };
                      return m.live
                        ? <LiveText {...props} onDone={() => setMessages((list) => list.map((x) => (x === m ? { ...x, live: false } : x)))} />
                        : (() => {
                          // лист с ячейками — когда у ответа есть вывод; иначе (старые и нестандартные ответы) обычный текст
                          const blocks = blocksOf(shaped, m.blocks);
                          if (!blocks.verdict) return <MarkdownMessage {...props} />;
                          if (blocks.why) blocks.why = radarWords(blocks.why, t('ai.radar'));
                          const last = index === messages.length - 1;
                          return <AnswerSheet blocks={blocks} md={{ cites: props.cites, onCite: props.onCite }} lang={langOf(m.text)} onOption={last && !isLoading ? (o) => handleSendMessage(o) : undefined} onBook={lawyerMode ? undefined : (spec) => (spec || m.category ? handleBookByTopic(spec || m.category) : navigate('/lawyers'))}
                            key={currentConversationId || 'new'} doneKey={currentConversationId ? `ai-steps:${currentConversationId}:${index}` : undefined}
                            onDraft={lawyerMode ? undefined : (kind) => navigate(`/draft?kind=${kind}`)}
                            onRemind={dossierOf() ? (d) => remind(dossierOf(), d) : undefined}
                            // в беседе по делу отмеченный шаг уходит в досье событием; сбой отметке в чате не мешает
                            onStepDone={dossierOf() ? (title) => { clientService.cabinet.stepDone(dossierOf().id, stripMarkdown(title)).catch(() => {}); } : undefined}
                          />;
                        })();
                    })()}
                  </div>
                )}

                {!m.live && sources.length > 0 && (
                  m.isError ? (
                    <div style={{ marginTop: 14 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginBottom: 9, fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>
                        <GavelOutlined sx={{ fontSize: 16, color: 'var(--accent-dark)' }} /> {t('cases.lawsNear')}
                      </div>
                      <LawSources sources={sources} />
                    </div>
                  ) : (
                    <details className="ai-fold" style={{ marginTop: 14 }} open={sources.some((x) => x.active === false)}>
                      <summary>
                        <span>
                          {t('ai.lawsCount', { n: sources.length }, langOf(m.text))}
                          {sources.some((x) => x.active === false) && <b style={{ color: 'var(--error)', fontWeight: 600 }}> · {t('cases.lawInactive', {}, langOf(m.text))}</b>}
                        </span>
                      </summary>
                      <LawSources sources={sources} lang={langOf(m.text)} />
                    </details>
                  )
                )}

                {/* Карточка «Важно» — предупреждение, что AI-ответ не заменяет юриста. */}
                {!m.live && m.savedFiles > 0 && <p style={{ margin: '12px 0 0', fontSize: 12.5, color: 'var(--text2)' }}>{t('ai.filesSaved', { n: m.savedFiles }, langOf(m.text))}</p>}
                {!m.isError && !m.live && m.category && <p style={{ margin: '12px 0 0', fontSize: 12.5, lineHeight: 1.5, color: 'var(--text3)' }}>{t('ai.cautionText', {}, langOf(m.text))}</p>}
                {/* ИИ просит уточнить — поля для ответа стоят прямо под его вопросом */}
                {index === messages.length - 1 && !isLoading && !m.live && askPoints(m.text).length > 0 && <ClarifyForm key={index} points={askPoints(m.text)} onSend={(text) => handleSendMessage(text)} />}
                {!m.isError && !m.live && (
                  <div className="ai-actions" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 20px', marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    {m.category && !lawyerMode && !m.blocks?.lawyer && ( // причину и кнопку уже показал лист ответа
                      <button
                        onClick={() => handleBookByTopic(m.category)}
                        disabled={bookingLoadingCat !== null}
                        className="console-btn primary" style={{ minHeight: 40 }}
                      >
                        {bookingLoadingCat === m.category ? t('ai.searching') : t('ai.bookByTopic')}
                      </button>
                    )}
                    {decisionHint(messages[index - 1]?.isUser ? messages[index - 1].text : '') && (
                      <button
                        onClick={() => navigate(calcLink(decisionHint(messages[index - 1].text)))}
                        className="ai-pill"
                      >
                        {t('calc.fromCase')}
                      </button>
                    )}
                    {index === messages.length - 1 && wantsFiles(m.text) && (
                      <button className="ai-pill" onClick={() => fileInputRef.current?.click()}>{t('ai.attachAsked')}</button>
                    )}
                    {index === messages.length - 1 && messages[index - 1]?.isUser && (
                      <button className="ai-pill" onClick={() => draft(messages[index - 1].text.split('\n\n📎')[0])}>{t('ai.askAgain')}</button>
                    )}
                    {!lawyerMode && <button
                      onClick={() => navigate('/portfolio')}
                      className="ai-act"
                    >
                      {t('ai.saveToPortfolio')}
                    </button>}
                    <button
                      onClick={() => handleCopyMessage(m.text, index)}
                      className="ai-act" style={copiedMessageIndex === index ? { color: 'var(--success)' } : undefined}
                    >
                      {copiedMessageIndex === index ? t('ai.copied') : t('ai.copy')}
                    </button>
                    <button onClick={() => printOne(index)} className="ai-act">{t('ai.printOne')}</button>
                    {currentConversationId && (
                      <span className="ai-rate">
                        <button type="button" aria-pressed={Boolean(m.pinned)} onClick={() => rate(m, !m.pinned, 'pinned')}>{t(m.pinned ? 'ai.pinned' : 'ai.pin')}</button>
                        <button type="button" aria-pressed={m.helpful === true} onClick={() => rate(m, true)}>{t('ai.helped')}</button>
                        <button
                          type="button"
                          aria-pressed={m.helpful === false}
                          // не помогло — сразу возвращаем вопрос в поле, чтобы спросить иначе
                          onClick={() => { rate(m, false); if (index === messages.length - 1 && messages[index - 1]?.isUser) draft(messages[index - 1].text.split('\n\n📎')[0]); }}
                        >{t('ai.notHelped')}</button>
                      </span>
                    )}
                  </div>
                )}
                {m.helpful === false && !lawyerMode && ( // кнопка записи по теме уже стоит выше, когда тема известна
                  <p className="ai-alldone" role="status">
                    <span>{t('ai.notHelpedOffer')}</span>
                    {!m.category && !m.blocks?.lawyer && <button type="button" className="ai-pill" onClick={() => navigate('/lawyers')}>{t('nav.findLawyer')}</button>}
                  </p>
                )}
                {!m.isError && !m.live && !lawyerMode && index === messages.length - 1 && currentConversationId && (() => {
                  const dossier = conversations.find((c) => c.id === currentConversationId)?.clientCase;
                  const asked = messages.filter((x) => x.isUser).map((x) => x.text);
                  if (!dossier && !looksLikeDispute(asked)) return null;
                  const title = caseTitle ?? caseTitleFrom(asked[asked.length - 1]); // название — из вопроса, на который ответили
                  return (
                    <div className="ai-guide">
                      <PathLine step={dossier ? 1 : 0} />
                      {dossier ? <>
                        <p>{t('path.dossierOn', { title: dossier.title })}</p>
                        <button type="button" className="console-btn primary" onClick={() => navigate(`/cases/${dossier.id}`)}>{t('path.openDossier')}</button>
                        <button type="button" className="thread-action" style={{ marginLeft: 20 }} onClick={() => (m.category ? handleBookByTopic(m.category) : navigate('/lawyers'))}>{t('path.hour')}</button>
                      </> : (
                        <form onSubmit={(e) => makeDossier(e, title)}>
                          <p>{t('path.offer')}</p>
                          <div className="thread-ask" style={{ marginTop: 10 }}>
                            <input aria-label={t('path.caseName')} value={title} maxLength={200} onChange={(e) => setCaseTitle(e.target.value)} placeholder={t('path.caseName')} />
                            <button type="submit" className="console-btn primary" disabled={makingCase || !title.trim()} style={{ minHeight: 40 }}>{t('path.make')}</button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          )
          );
        })}

        {/* индикатор один и тот же (счётчик времени не сбрасывается): до черновика — список этапов, с черновиком — строка над ним */}
        {isLoading && <Thinking compact={Boolean(stage?.draft)} stage={stage?.stage} found={stage?.found} sources={lawsLive ? undefined : stage?.sources} log={stage?.log} files={messages[messages.length - 1]?.files?.length > 0} />}

        {/* короткий режим: черновик растёт тем же листом — вывод первым, риски и шаги следом; до сверки он помечен */}
        {isLoading && stage?.draft && (() => {
          // порция может оборваться посреди слова («ГК Р») — недописанное слово придерживаем до следующей порции
          const shaped = shapeAnswer(stage.draft.replace(/[\p{L}\p{N}]+$/u, ''), []);
          const blocks = blocksOf(shaped);
          return (
            <div className="ai-msg ai-draft" aria-live="off" style={{ alignSelf: 'flex-start', width: '100%', maxWidth: 800, display: 'flex', gap: 10 }}>
              <span className="ai-av" aria-hidden="true" style={{ flexShrink: 0, marginTop: 14 }}><Logo markOnly height={22} /></span>
              <div style={{ flex: 1, minWidth: 0, padding: '12px 0 0' }}>
                <div className="ai-answer" style={{ fontSize: 16, lineHeight: 1.6, color: 'var(--text)', wordBreak: 'break-word' }}>
                  {blocks.verdict ? <AnswerSheet blocks={blocks} md={{ cites: [] }} lang={langOf(stage.draft)} /> : <MarkdownMessage text={shaped} cites={[]} />}
                  <p className="ai-draft-note">{t('ai.draftNote')}</p>
                </div>
              </div>
            </div>
          );
        })()}


        <div ref={messagesEndRef} />
      </div>

      {/* Composer */}
      <div
        className={dropping ? 'ai-composer dropping' : 'ai-composer'} style={{ borderTop: '1px solid var(--border)', padding: '10px 20px 8px', background: 'var(--surface)', zIndex: 2 }}
        // файл можно перетащить на поле или вставить из буфера — как выбрать скрепкой
        onDragOver={(e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); setDropping(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropping(false); }}
        onDrop={(e) => { e.preventDefault(); setDropping(false); addFiles(e.dataTransfer.files); }}
        onPaste={(e) => { if (e.clipboardData?.files?.length) { e.preventDefault(); addFiles(e.clipboardData.files); } }}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".jpg,.jpeg,.png,.pdf,.docx,.txt"
          style={{ display: 'none' }}
          onChange={handleFileSelect}
        />

        {/* Приложенные файлы — ярлыки в ряд: расширение, имя, размер, убрать */}
        {dropping && <p className="ai-drop" role="status">{t('ai.dropHere')}</p>}
        {attachedFiles.length > 0 && (
          <ul className="ai-files">
            {attachedFiles.map((file, i) => (
              <li key={`${file.name}-${i}`}>
                <b>{(file.name.split('.').pop() || '').toUpperCase().slice(0, 4)}</b>
                <span title={file.name}>{file.name}</span>
                <small>{formatSize(file.size)}</small>
                <button type="button" aria-label={`${t('ai.removeFile')}: ${file.name}`} onClick={() => removeFile(i)}><CloseOutlined sx={{ fontSize: 15 }} /></button>
              </li>
            ))}
          </ul>
        )}

        {/* Voice input panel */}
        {voiceOn && (
          <div style={{
            display: 'flex', alignItems: 'center', gap: 12, padding: '8px 12px', marginBottom: 12,
            background: 'var(--card-glass)', backdropFilter: 'blur(24px) saturate(180%)', WebkitBackdropFilter: 'blur(24px) saturate(180%)',
            border: '1px solid var(--card-brd)', borderRadius: 'var(--radius)', animation: 'voiceIn 0.32s cubic-bezier(.34,1.56,.64,1) both',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4, height: 34 }}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((b) => (
                <span key={b} className="vbar" style={{ height: 34, animationDelay: `${b * 0.09}s` }} />
              ))}
            </div>
            <div style={{ fontSize: 14, color: voiceText ? 'var(--text)' : 'var(--text2)', textAlign: 'center', minHeight: 20, maxWidth: 420, lineHeight: 1.4 }}>
              {voiceText || `${t('ai.listening')}…`}
            </div>
            <button
              onClick={stopVoice}
              style={{ background: 'var(--accent)', border: 'none', color: '#FFFFFF', fontSize: 13, fontWeight: 500, letterSpacing: 0, padding: '11px 26px', borderRadius: 22, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              {t('ai.stop')}
            </button>
          </div>
        )}

        {/* Input row */}
        <div className="ai-field" style={{ display: 'flex', alignItems: 'flex-end', gap: 8, background: 'var(--canvas)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)', padding: '5px 6px 5px 8px' }}>
          <button
            onClick={() => fileInputRef.current?.click()}
            aria-label={t('ai.attachFile')}
            disabled={capabilities?.ai === false}
            title={t('ai.attachFile')}
            style={{ background: 'transparent', border: 'none', color: 'var(--text3)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, borderRadius: 'var(--radius)' }}
          >
            <AttachFileOutlined sx={{ fontSize: 20 }} />
          </button>
          <textarea
            ref={inputRef}
            className="ai-input"
            value={inputMessage}
            // поле растёт вместе с текстом; пока ИИ отвечает, следующий вопрос уже можно набирать
            onChange={(e) => { setInputMessage(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 146)}px`; }}
            onKeyDown={handleKeyDown}
            placeholder={t(isLoading ? 'ai.placeholderBusy' : 'ai.placeholder')}
            rows={1}
            disabled={capabilities?.ai === false || !online}
            style={{ flex: 1, border: 'none', outline: 'none', resize: 'none', fontFamily: 'inherit', fontSize: 15, color: 'var(--text)', padding: '7px 0', lineHeight: 1.45, maxHeight: 146 }}
          />
          <button
            onClick={toggleVoice}
            aria-label={t('ai.voiceInput')}
            disabled={capabilities?.ai === false}
            title={t('ai.voiceInput')}
            style={{
              background: voiceOn ? 'var(--accent)' : 'transparent', border: 'none', width: 36, height: 36, borderRadius: 'var(--radius)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: voiceOn ? '#FFFFFF' : 'var(--text3)', cursor: 'pointer',
            }}
          >
            <MicNoneOutlined sx={{ fontSize: 20 }} />
          </button>
          <button
            onClick={isLoading ? () => stopRef.current?.abort() : handleSendMessage}
            aria-label={t(isLoading ? 'ai.stop' : 'ai.send')}
            title={t(isLoading ? 'ai.stop' : 'ai.send')}
            disabled={!isLoading && (!armed || capabilities?.ai === false || !online)}
            className={`send-btn${armed && !isLoading ? ' armed' : ''}`}
            style={{
              background: 'var(--accent)', border: 'none', width: 36, height: 36, borderRadius: 'var(--radius)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF',
              cursor: armed || isLoading ? 'pointer' : 'default', opacity: armed || isLoading ? 1 : 0.55,
            }}
          >
            {isLoading ? <StopOutlined sx={{ fontSize: 20 }} /> : <SendOutlined sx={{ fontSize: 18 }} />}
          </button>
        </div>
        {/* Честно о хранении: что остаётся у нас и как это стереть */}
        {/* одна тихая строка; обещание о данных не убрано — раскрывается по нажатию */}
        <div className="ai-hint">
          {!isPhone && <span>{t('ai.keysHint')} ·</span>}
          <details className="ai-store"><summary>{t('ai.storeHow')}</summary>{t('ai.storeNote')}</details>
        </div>
      </div>
    </div>
  );

  return (
    <GlassShell active={lawyerMode ? '/lawyer/ai' : '/ai-chat'} focus={wide} title={t('ai.title')} subtitle={t(lawyerMode ? 'ai.subtitleLawyer' : 'ai.subtitle')} role={role}>
      <div className="ai-page" style={containerStyle}>
        {compact ? <Drawer anchor="right" open={Boolean(side)} onClose={() => setSide(null)} onClick={(e) => { if (e.target.closest('.ai-conv button:not(.ai-conv-del), .console-btn')) setSide(null); }}>{side === 'lawyers' ? lawyersPanel : conversationsPanel}</Drawer> : conversationsPanel}
        {chatPanel}
        {lawsPanel || (!compact && !lawyerMode && lawyersPanel)}
      </div>
      <AILimitUpsell
        open={showLimitUpsell}
        onClose={() => setShowLimitUpsell(false)}
        onUpgraded={() => setShowLimitUpsell(false)}
      />
      <BookingModal
        open={Boolean(bookingLawyer)}
        onClose={() => setBookingLawyer(null)}
        lawyer={bookingLawyer || {}}
        // юрист получает вопрос словами человека — пересказывать его в записи не нужно
        problemText={(() => {
          const asked = ([...messages].reverse().find((x) => x.isUser)?.text || '').split('\n\n📎')[0].slice(0, 400);
          const said = sentencesOf(stripMarkdown([...messages].reverse().find((x) => !x.isUser && !x.isError)?.text || ''))[0];
          return asked && said ? `${asked}\n\n${t('ai.aiSaid')}: ${said.slice(0, 300)}` : asked;
        })()}
      />
      <style>{`
:root:root .glass-shell-sheet textarea.ai-input{border-radius:0;padding:7px 2px !important;background:none !important;border:0 !important;box-shadow:none !important}
.ai-pill,.ai-act{font:inherit;font-size:13px;min-height:36px;padding:0;background:none;border:0;border-bottom:1px solid transparent;color:var(--text2);cursor:pointer}
.ai-pill{color:var(--accent-dark);font-weight:600}
.ai-pill:hover,.ai-act:hover{color:var(--text);border-bottom-color:var(--border-strong)}
.ai-examples{list-style:none;margin:20px auto 0;padding:0;max-width:460px;text-align:left;border-top:1px solid var(--border)}
.ai-examples button{position:relative;display:block;width:100%;min-height:44px;padding:11px 8px 11px 26px;font:inherit;font-size:14px;line-height:1.4;text-align:left;color:var(--text);background:none;border:0;border-bottom:1px solid var(--border);cursor:pointer;transition:padding-left .2s,background-color .2s}
.ai-examples button::before{content:"";position:absolute;left:6px;top:17px;width:8px;height:8px;box-sizing:border-box;border:1.5px solid var(--accent);transform:rotate(45deg);transition:background-color .2s}
.ai-examples button:hover,.ai-examples button:focus-visible{background:var(--nav-hover);padding-left:32px;outline:none}
.ai-examples button:hover::before,.ai-examples button:focus-visible::before{background:var(--accent)}
.ai-examples li{animation:aiIn .4s ease both}.ai-examples li:nth-child(2){animation-delay:.07s}.ai-examples li:nth-child(3){animation-delay:.14s}.ai-examples li:nth-child(4){animation-delay:.21s}
@media print{
.ai-page{display:block !important;height:auto !important}
.ai-page>*:not(.ai-chat){display:none !important}
.ai-chat{display:block !important;height:auto !important;overflow:visible !important;border:0 !important;background:none !important;box-shadow:none !important}
.ai-message-region{display:block !important;overflow:visible !important;padding:0 !important}
.ai-composer,.ai-bar,.ai-pins,.ai-guide,.ai-actions,.ai-thinking,.ai-msg button:not(.law-cite):not(.ai-num){display:none !important}
.ai-msg{max-width:100% !important;margin:0 0 14px;break-inside:avoid}
:root[data-print-msg] [data-msg]:not([data-print]),.ai-msg p.ai-alldone{display:none !important}
/* лист длиннее страницы: рвём между ячейками, а не уносим весь ответ на новую страницу; номер шага печатаем контуром (фон в печати не идёт) */
.ai-msg:has(.ai-sheet){break-inside:auto}
.ai-risk,.ai-answer ol.ai-steps>li,.ai-deadline,.ai-fold{break-inside:avoid}
.ai-cell h3{break-after:avoid}
.ai-num{color:var(--text) !important}
.ai-num::before{background:none !important;box-shadow:none !important;border:1px solid var(--text2)}
}
.ai-pins{position:sticky;top:-28px;margin:-28px -28px 0;z-index:2;display:grid;gap:2px;padding:8px 28px;background:var(--surface);border-bottom:1px solid var(--border)}
.ai-pins label{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--text3)}
:root:root .glass-shell-sheet .ai-pins input{flex:1;min-width:0;font:inherit;font-size:13px;color:var(--text);background:none !important;border:0 !important;border-bottom:1px solid var(--border) !important;border-radius:0;box-shadow:none !important;padding:4px 0;outline:0}
:root:root .glass-shell-sheet .ai-pins input:focus{border-bottom-color:var(--accent) !important}
.ai-pins button{font:inherit;font-size:12.5px;text-align:left;color:var(--text2);background:none;border:0;border-left:2px solid var(--accent);padding:3px 0 3px 10px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ai-pins button:hover{color:var(--text)}
.ai-rate{display:inline-flex;flex-wrap:wrap;gap:0 14px;margin-left:auto}.ai-rate button{white-space:nowrap}
.ai-rate button{font:inherit;font-size:12px;color:var(--text3);background:none;border:0;padding:6px 0;cursor:pointer;border-bottom:1px solid transparent}
.ai-rate button:hover{color:var(--text)}
.ai-rate button[aria-pressed="true"]{color:var(--accent-dark);font-weight:600;border-bottom-color:var(--accent)}
.ai-field:focus-within{border-color:var(--accent) !important}
@media(min-width:601px){:root:root .ai-field button{min-width:36px !important;min-height:36px !important}}
.ai-thinking{align-self:flex-start;display:block;width:min(660px,100%);padding:4px 0}
.ai-thinking p{margin:0;font-size:14px;color:var(--text)}
.ai-thinking p span{color:var(--text2)}
.ai-thinking time{margin-left:10px;font-variant-numeric:tabular-nums;color:var(--text3);font-size:13px}
.ai-thinking>div{flex:1;min-width:0}
.ai-thinking p b{display:inline-block;animation:aiIn .35s ease both}
.ai-trace-steps{list-style:none;margin:10px 0 8px;padding:0;display:grid;gap:6px;font-size:13.5px;color:var(--text3)}
.ai-trace-steps>li{display:flex;align-items:baseline;gap:10px;animation:aiIn .35s ease both}
.ai-trace-steps>li::before{content:'';flex:none;width:7px;height:7px;align-self:center;transform:rotate(45deg);border:1px solid var(--border-strong)}
.ai-trace-steps>li.done{color:var(--text2)}.ai-trace-steps>li.done::before{background:var(--accent);border-color:var(--accent)}
.ai-trace-steps>li.now{color:var(--text);font-weight:600}.ai-trace-steps>li.now::before{border-color:var(--accent);animation:aiBeat 1.2s ease-in-out infinite}
.ai-trace-steps>li:has(.ai-found){flex-wrap:wrap}
.ai-found{flex:0 0 100%;list-style:none;margin:2px 0 4px;padding:0 0 0 17px;display:grid;gap:3px;font-size:13px;font-weight:400;color:var(--text2)}
.ai-found li{animation:aiIn .35s ease both;overflow-wrap:anywhere}.ai-found b{font-weight:600;color:var(--text)}
.ai-found button{min-height:32px;padding:0;border:0;background:none;font:inherit;color:inherit;text-align:left;cursor:pointer}
.ai-found li>button:hover,.ai-found li>button[aria-expanded="true"]{text-decoration:underline;text-decoration-color:var(--accent);text-underline-offset:3px}
.ai-found button:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:4px}
.ai-found em{font-style:normal;color:var(--error)}
.ai-found-text{margin:4px 0 8px;padding:10px 12px;border-radius:14px;background:color-mix(in srgb,var(--surface) 70%,transparent);border:1px solid var(--sheet-brd,var(--border));box-shadow:inset 0 1px 2px rgba(0,0,0,.06);max-width:100%;box-sizing:border-box}
.ai-found-text p{margin:0;max-height:240px;overflow-y:auto;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.6;color:var(--text)}
.ai-found-text small{display:block;margin-top:8px;color:var(--text3)}.ai-found-text a{display:inline-block;margin-top:8px;font-size:13px;color:var(--accent-dark)}
.ai-laws-live .ai-found{padding:0;gap:6px}
.ai-found-more{display:none}.ai-found-more button{color:var(--accent-dark);min-height:44px}
@media(max-width:600px){.ai-found:not(.all) li:nth-child(n+5):not(.ai-found-more){display:none}.ai-found-more{display:block}}
.ai-thinking>summary{display:flex;flex-wrap:wrap;align-items:center;gap:4px 10px;list-style:none;font-size:14px;color:var(--text2);cursor:default}
.ai-thinking>summary::-webkit-details-marker{display:none}.ai-thinking>summary b{color:var(--text);font-weight:600}.ai-thinking>summary time{margin-left:0}
.ai-thinking>.ai-trace-steps,.ai-thinking>small{margin-left:36px}.ai-thinking>small{display:block}
.ai-thinking-fold>summary{min-height:44px;cursor:pointer}.ai-thinking-fold>summary::after{content:'+';color:var(--text3)}.ai-thinking-fold[open]>summary::after{content:'−'}
.ai-thinking-fold>summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:8px}
@media(prefers-reduced-motion:reduce){.ai-found li{animation:none}}
.ai-trace-steps time{margin-left:auto;font-size:12px;font-variant-numeric:tabular-nums;color:var(--text3);font-weight:400}
@keyframes aiBeat{50%{background:var(--accent);transform:rotate(45deg) scale(1.35)}}
.ai-trace{margin:0 0 12px;max-width:340px;font-size:12.5px;color:var(--text3)}
.ai-trace summary{cursor:pointer;list-style:none;display:inline-flex;align-items:center;gap:8px;min-height:28px}
.ai-trace summary::-webkit-details-marker{display:none}
.ai-trace summary::before{content:'';width:6px;height:6px;transform:rotate(45deg);background:var(--accent)}
.ai-trace summary::after{content:'›';transition:transform .2s}.ai-trace[open] summary::after{transform:rotate(90deg)}
.ai-trace summary:hover{color:var(--text)}
.ai-fresh .ai-sheet>:nth-child(2){animation-delay:.25s}.ai-fresh .ai-sheet>:nth-child(3){animation-delay:.5s}.ai-fresh .ai-sheet>:nth-child(4){animation-delay:.75s}.ai-fresh .ai-sheet>:nth-child(5){animation-delay:1s}.ai-fresh .ai-sheet>:nth-child(n+6){animation-delay:1.25s}
.ai-files{list-style:none;margin:0 0 10px;padding:0;display:flex;flex-wrap:wrap;gap:8px}
.ai-files li{display:flex;align-items:center;gap:8px;max-width:100%;min-height:36px;padding:0 4px 0 10px;border:1px solid var(--border-strong);border-radius:8px;font-size:13px;color:var(--text);animation:aiIn .3s ease both}
.ai-files b{font-size:10.5px;font-weight:700;color:var(--accent-dark)}
.ai-files span{min-width:0;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ai-files small{color:var(--text3);white-space:nowrap}
.ai-files button{display:grid;place-items:center;width:28px;height:28px;min-width:0;min-height:0;padding:0;border:0;background:none;color:var(--text3);cursor:pointer;border-radius:6px}
.ai-files button:hover{color:var(--error)}
.ai-composer.dropping{outline:2px dashed var(--accent);outline-offset:-6px}
.ai-drop{margin:0 0 10px;font-size:13px;color:var(--accent-dark)}
.ai-clarify{margin-top:14px;padding-bottom:4px;color:var(--text);animation:aiIn .4s ease both}
.ai-clarify .ai-num{cursor:default}
.ai-clarify label{display:grid;gap:8px}
.ai-clarify label>b{font-weight:600}
.ai-clarify .ai-options button{font-weight:500;color:var(--text)}
.ai-clarify .ai-options button[aria-pressed="true"]{background:var(--nav-active);border-color:var(--accent);color:var(--accent-dark);font-weight:600;text-decoration:none !important}
/* поля и варианты — то же стекло, что у полей кабинета (glass.css, вариант B): полупрозрачная заливка, тонкая кромка, блик сверху */
.ai-clarify input,.ai-own input{width:100%;min-height:44px;padding:0 14px;border-radius:14px;background:color-mix(in srgb,var(--surface) 70%,transparent);border:1px solid var(--sheet-brd);box-shadow:inset 0 1px 0 rgba(255,255,255,.08),inset 0 1px 2px rgba(0,0,0,.06);color:var(--text);font:inherit;font-size:16px;outline:0;transition:border-color .2s}
.ai-clarify input:focus,.ai-own input:focus{border-color:var(--accent)}
.ai-clarify>div{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:16px}
.ai-clarify>div small{margin:0}
.ai-own{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;margin-top:10px}.ai-own input{flex:1 1 200px;width:auto}
@keyframes aiPull{0%{background-size:0 1.5px,calc(100% - 26px) 1.5px}75%,100%{background-size:calc(100% - 26px) 1.5px,calc(100% - 26px) 1.5px}}
@keyframes aiIn{from{opacity:0;transform:translateY(5px)}}
.ai-actions,.ai-guide,.ai-msg .law-src,.ai-sheet>*{animation:aiIn .4s ease both}
.ai-sheet>:nth-child(2){animation-delay:.06s}.ai-sheet>:nth-child(3){animation-delay:.12s}.ai-sheet>:nth-child(n+4){animation-delay:.18s}
.ai-sheet{font-size:14.5px;line-height:1.55}
.ai-answer .ai-sheet p{margin:0}
.ai-verdict{font-size:20px;line-height:1.3;font-weight:600;margin-bottom:12px}
.ai-verdict strong{font-weight:inherit}
.ai-why{margin-bottom:16px}.ai-answer .ai-why p+p,.ai-answer .ai-why p+ul,.ai-answer .ai-why p+ol,.ai-answer .ai-why ul+p,.ai-answer .ai-why blockquote+p{margin-top:10px}
.ai-cell{border-top:1px solid var(--border);padding:16px 0}
.ai-cell h3{margin:0 0 10px;font-size:13px;font-weight:600;color:var(--text2)}
.ai-cell small{display:block;margin-top:10px;font-size:12.5px;color:var(--text3)}
.ai-fold{border-top:1px solid var(--border)}
.ai-fold>summary{list-style:none;cursor:pointer;min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:14px;font-weight:600;color:var(--text)}
.ai-fold>summary::-webkit-details-marker{display:none}
.ai-fold>summary::after{content:"";flex:none;width:8px;height:8px;border-right:1.5px solid var(--text2);border-bottom:1.5px solid var(--text2);transform:rotate(45deg);margin:0 6px 4px 0}
.ai-fold[open]>summary::after{transform:rotate(-135deg);margin-bottom:-4px}
.ai-fold>summary:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ai-fold>:not(summary){margin-bottom:14px}
.ai-sheet .ai-fold>:not(summary){color:var(--text2)}
.ai-sheet .ai-fold ul{margin-top:0;padding-left:18px}
.ai-risk{position:relative;display:grid;grid-template-columns:22px minmax(0,1fr);column-gap:12px;--lv:var(--error)}.ai-risk+.ai-risk{margin-top:18px}
.ai-risk[data-level=medium]{--lv:var(--warning)}.ai-risk[data-level=low]{--lv:var(--accent)}
.ai-risk-sign{width:22px;height:22px;fill:none;color:color-mix(in srgb,var(--lv) 75%,var(--text));stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.ai-risk::before{content:"";position:absolute;left:10.5px;top:26px;bottom:4px;width:1px;background:color-mix(in srgb,var(--lv) 45%,var(--border));transform-origin:top;animation:aiDraw .45s ease both;animation-delay:calc(.15s + var(--i,0)*.1s)}
.ai-risk:not(:has(p))::before{display:none}
.ai-risk b{display:block;font-weight:600}
.ai-risk-lv{display:block;font-size:13px;font-weight:600;color:color-mix(in srgb,var(--lv) 70%,var(--text))}
.ai-risk p{position:relative;margin:6px 0 0;color:var(--text2)}
.ai-risk p>i{margin-right:8px;font-style:normal;font-size:12.5px;font-weight:400;color:var(--text3)}
.ai-risk p::before{content:"";position:absolute;left:-25.5px;top:.6em;width:5px;height:5px;border-radius:50%;background:color-mix(in srgb,var(--lv) 60%,var(--text3))}
.ai-risk p.ai-act{color:var(--text);font-weight:600}
.ai-risk p.ai-act::before{left:-26.5px;top:.5em;width:7px;height:7px;border-radius:0;background:var(--accent);transform:rotate(45deg)}
@media(max-width:600px){.ai-risk p>i{display:block;margin:0}}
.ai-deadline span{display:block;color:var(--text2)}
.ai-answer ol.ai-steps{list-style:none;margin:0;padding:0}
.ai-answer ol.ai-steps>li{position:relative;isolation:isolate;margin:0;padding:0 0 18px 40px;animation:aiIn .45s ease both;animation-delay:calc(.2s + var(--i,0)*.14s)}
.ai-answer ol.ai-steps>li:last-child{padding-bottom:0}
.ai-steps>li:not(:last-child)::before{content:"";position:absolute;left:11px;top:26px;bottom:0;border-left:1.5px solid var(--accent);transform-origin:top;animation:aiDraw .5s ease both;animation-delay:calc(.4s + var(--i,0)*.14s)}
@keyframes aiDraw{from{transform:scaleY(0)}}
.ai-num{position:absolute;left:0;top:0;width:24px;height:24px;min-width:0;min-height:0;display:grid;place-items:center;padding:0;border:0;background:none;font:inherit;font-size:12px;font-weight:600;color:var(--on-accent);cursor:pointer}
.ai-num::after{content:"";position:absolute;inset:-10px}
.ai-num:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.ai-num:hover::before{background:var(--accent-dark)}
.ai-steps>li.done>.ai-num{color:var(--accent-dark)}
.ai-steps>li.done>.ai-num::before{background:var(--nav-active);box-shadow:inset 0 0 0 1.5px var(--accent)}
.ai-steps>li.done>div,.ai-steps>li.done>dl{opacity:.55;transition:opacity .25s}
.ai-steps .ai-pill{margin-top:4px}
.ai-deadline{flex-wrap:wrap}
.ai-bar{display:flex;justify-content:flex-end;gap:20px;padding:4px 20px 0}
@media(max-width:600px){.ai-bar{justify-content:space-between;gap:8px;padding:2px 14px 0;border-bottom:1px solid var(--border)}.ai-bar .ai-act{white-space:nowrap}}
/* на страницах ИИ нижней командной строки нет — место под неё отдаём чату */
@media(max-width:1023px){.screen:has(.ai-page){padding:8px 8px calc(8px + env(safe-area-inset-bottom)) !important}}
.ai-hint{display:flex;flex-wrap:wrap;gap:0 5px;margin:6px 4px 0;font-size:11.5px;line-height:1.45;color:var(--text3)}.ai-store[open]{flex-basis:100%}.ai-store summary{display:inline;cursor:pointer;list-style:none;text-decoration:underline dotted;text-underline-offset:3px}.ai-store summary::-webkit-details-marker{display:none}.ai-store summary:hover{color:var(--text2)}.ai-store[open] summary{display:block;margin-bottom:2px}
.ai-wide .ai-pins{margin-inline:0;padding-inline:0}
.ai-wide .ai-message-region,.ai-wide .ai-composer{padding-inline:max(28px,calc((100% - 980px)/2)) !important}
.ai-alldone{display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);font-size:14px;color:var(--text2);animation:aiIn .35s ease both}
.ai-alldone span{flex:1 1 220px}
.ai-num::before{content:"";position:absolute;inset:3px;background:var(--accent);transform:rotate(45deg);z-index:-1}
.ai-steps dl{margin:6px 0 0;display:grid;grid-template-columns:max-content 1fr;gap:2px 12px;font-size:13.5px}
.ai-steps dt{color:var(--text3)}.ai-steps dd{margin:0}
.ai-deadline{display:flex;gap:14px}.ai-deadline+.ai-deadline{margin-top:12px}
.ai-deadline>i{animation:stageLoop .7s cubic-bezier(.34,1.4,.64,1) .3s both;flex:none;width:26px;height:26px;margin-top:1px;border:1.5px solid var(--accent);border-radius:50%;display:grid;place-items:center}
.ai-deadline>i::before{content:"";width:9px;height:9px;background:var(--accent);transform:rotate(45deg)}
.ai-deadline b{display:block;font-size:18px;line-height:1.3;font-weight:600}
.ai-sheet .ai-ask{font-size:16px;font-weight:600;margin-bottom:12px}
.ai-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ai-options button{font:inherit;font-weight:600;min-height:44px;padding:10px 16px;text-align:left;color:var(--accent-dark);background:color-mix(in srgb,var(--surface) 70%,transparent);border:1px solid var(--sheet-brd);box-shadow:inset 0 1px 0 rgba(255,255,255,.08),inset 0 1px 2px rgba(0,0,0,.06);border-radius:var(--radius);cursor:pointer;transition:background .2s,border-color .2s}
.ai-options button:hover:not(:disabled),.ai-options button:focus-visible{background:var(--nav-active);border-color:var(--accent);outline:none}
.ai-options button:disabled{cursor:default;opacity:.6}
@media(max-width:600px){.ai-options{grid-template-columns:1fr}.ai-verdict{font-size:18px}}
.ai-thinking small{font-size:12px;color:var(--text3)}
.ai-knot{display:block;flex:none;align-self:flex-start;width:24px;height:24px;margin-top:-2px}
.ai-knot svg{overflow:visible}
.ai-knot .logo-lawyer path{stroke-dasharray:100;animation:aiWeave 2.4s cubic-bezier(.6,0,.3,1) infinite}
@keyframes aiWeave{0%{stroke-dashoffset:100}45%,60%{stroke-dashoffset:0}100%{stroke-dashoffset:-100}}
.ai-caret{display:inline-block;width:7px;height:7px;margin-left:2px;background:var(--accent);transform:rotate(45deg);animation:pulse 1s infinite}
.ai-answer blockquote{margin:10px 0;padding:2px 0 2px 14px;border-left:2px solid var(--accent);color:var(--text2);font-size:13.5px;line-height:1.55}
.ai-answer blockquote p{margin:0}
.ai-answer em{color:var(--text2)}
.ai-answer ol{margin:8px 0;padding-left:22px}
.ai-answer ol li{margin:4px 0;padding-left:2px}
.ai-answer ol li::marker{color:var(--accent-dark);font-weight:600}
textarea.ai-input::placeholder{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media(max-width:600px){.ai-pins{top:-14px;margin:-14px -10px 0;padding:6px 10px}.ai-thinking{max-width:100%}}
@media(prefers-reduced-motion:reduce){.ai-clarify,.ai-trace-steps>li,.ai-trace-steps>li.now::before,.ai-files li,.ai-knot .logo-lawyer path,.ai-caret,.ai-thinking p b,.ai-thinking .thread-stages>.now,.ai-actions,.ai-guide,.ai-msg .law-src,.ai-sheet>*,.ai-alldone,.ai-answer ol.ai-steps>li,.ai-steps>li::before,.ai-risk::before,.ai-deadline>i,.ai-examples li{animation:none}.ai-examples button{transition:none}}
/* пока написан один вывод — ромб в конце строки: текст ещё идёт */
.ai-draft .ai-verdict:only-child::after{content:'';display:inline-block;width:7px;height:7px;margin-left:6px;background:var(--accent);transform:rotate(45deg);animation:pulse 1s infinite}@media(prefers-reduced-motion:reduce){.ai-draft .ai-verdict:only-child::after{animation:none}}
.ai-draft-note{margin:14px 0 0;font-size:12.5px;color:var(--text3)}.ai-draft button{pointer-events:none}
.ai-conv-del{opacity:.45;transition:opacity .15s}.ai-conv:hover .ai-conv-del,.ai-conv-del:focus-visible{opacity:1}.ai-conv-del:hover{color:var(--error)}@media(hover:none){.ai-conv-del{opacity:.8}}@media(max-width:600px){.ai-message-region{padding:14px 10px !important;gap:12px !important}.ai-msg{max-width:100% !important}.ai-av{display:none !important}.ai-composer{position:sticky;bottom:0;padding:10px max(10px,env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(10px,env(safe-area-inset-left)) !important}.ai-composer button{min-width:44px !important;min-height:44px !important}.ai-pill,.ai-act,.ai-rate button{min-height:44px}}`}</style>
    </GlassShell>
  );
};

export default AIChatPageGlass;
