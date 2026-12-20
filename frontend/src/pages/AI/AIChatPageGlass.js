import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { Drawer, useMediaQuery } from '@mui/material';
import { toast } from 'react-toastify';
import { SendOutlined, StopOutlined, AttachFileOutlined, MicNoneOutlined, DescriptionOutlined, CloseOutlined, GavelOutlined, DeleteOutline, Add, ArrowUpwardRounded, ArrowForwardRounded, ArrowDownwardRounded } from '../../components/UI/iconSet';
import clientService from '../../services/clientService';
import GlassShell from '../../components/GlassKit/GlassShell';
import NotificationCenter from '../../components/UI/NotificationCenter';
import AILimitUpsell from '../../components/AILimitUpsell';
import BookingModal from '../../components/BookingModal';
import LawSources from '../../components/LawSources';
import { calcLink, decisionHint } from '../Tools/calcMath';
import AnswerSheet from './AnswerSheet';
import Questions, { answersOf } from './Questions';
import { blocksOf, splitHeard } from './answerBlocks';
import { docSheet, sheetBody } from './docSheet';
import DocPaper, { DocLive, DocRow, leftIn } from './DocPaper';
import Icon from '../../components/UI/Icon';
import Splitter from '../../components/UI/Splitter';
import { askPoints, langOf, radarWords, sentencesOf, wantsFiles, caseTitleFrom, looksLikeDispute, accent, shapeAnswer, stripMarkdown } from './aiFormat';
import { specLabel } from '../../utils/specLabel';
import { openStage } from '../../utils/clientStage';
import PathLine from '../../components/Thread/PathLine';
import MarkdownMessage, { lawNumber } from '../../components/MarkdownMessage';
import { useTranslation } from '../../i18n';
import api from '../../services/api';
import Logo, { meetLogo } from '../../components/Brand/Logo';
import SwipeRow from '../../components/UI/SwipeRow';
import { useNews } from '../../utils/news';
import { notGone, removeChat } from '../../utils/goneChats';
import Thinking, { Found, Trace, growLog } from './Thinking';
import ClarifyForm from './ClarifyForm';
import LiveText from './LiveText';
import { PhoneTop, PhoneMenu, PhoneSheet, PhoneActions, useVisibleArea } from '../../components/GlassKit/PhoneChrome';
import './desk.css';

/*
  Чат ИИ (/ai-chat, у юриста /lawyer/ai). На компьютере: беседы слева, разговор, справа панель — лист документа, законы, юристы.
  На планшете беседы и панель выдвижные; на телефоне своя обвязка (GlassKit/PhoneChrome).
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
  const firstName = useSelector((s) => s.auth.user?.name || '').trim().split(/\s+/)[0];
  const cameraRef = useRef(null);
  const photoRef = useRef(null);
  const pageRef = useRef(null);
  const [sheet, setSheet] = useState(null); // лист снизу на телефоне: 'add', 'chat' или номер ответа
  const [finding, setFinding] = useState(false);
  const [offerOff, setOfferOff] = useState(null); // беседа, в которой человек отказался от предложенного шага
  const [atEnd, setAtEnd] = useState(true);
  useVisibleArea(isPhone);
  useEffect(() => {
    const page = pageRef.current;
    if (!isPhone || !page) return undefined;
    // лента знает высоту поля, поэтому последняя строка не прячется под ним, даже когда поле выросло
    const dock = page.querySelector('.ai-composer');
    const size = new ResizeObserver(() => page.style.setProperty('--dock', `${dock.offsetHeight}px`));
    size.observe(dock);
    const end = new IntersectionObserver(([e]) => setAtEnd(e.isIntersecting), { root: page.querySelector('.ai-message-region'), rootMargin: '0px 0px -40px' });
    end.observe(messagesEndRef.current);
    return () => { size.disconnect(); end.disconnect(); };
  }, [isPhone]);

  const [inputMessage, setInputMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [convSearch, setConvSearch] = useState('');
  const [currentConversationId, setCurrentConversationId] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [cited, setCited] = useState(null); // какая статья последнего ответа открыта справа по ярлыку
  const [panel, setPanel] = useState(null); // правая панель: 'doc' | 'laws' | 'lawyers', null — закрыта
  const [docAt, setDocAt] = useState(null); // номер ответа, чей документ на листе
  const [, redraw] = useState(0); // лист изменился — строка документа в беседе пересчитывает пустые места
  const roomy = useMediaQuery('(min-width:1280px)'); // хватает места на меню, разговор и лист сразу
  const [stage, setStage] = useState(null); // этап работы ИИ, если сервер его сообщает
  const inputRef = useRef(null);
  const [find, setFind] = useState(''); // поиск по тексту открытой беседы
  const found = (m) => messages.length <= 6 || !find.trim() || (m.text || '').toLowerCase().includes(find.trim().toLowerCase());
  // поиск по открытой беседе: одно поле для полосы над беседой (компьютер) и закреплённой строки (телефон)
  const findField = (
    <label>
      <input
        type="search"
        autoFocus
        value={find}
        placeholder={t('ai.findInChat')}
        onChange={(e) => {
          setFind(e.target.value);
          const q = e.target.value.trim().toLowerCase();
          const at = q ? messages.findIndex((m) => (m.text || '').toLowerCase().includes(q)) : -1;
          if (at >= 0) document.querySelector(`[data-msg="${at}"]`)?.scrollIntoView({ block: 'center' });
        }}
        onKeyDown={(e) => { if (e.key === 'Escape') { setFind(''); setFinding(false); } }}
      />
      {find.trim() && <span role="status">{t('ai.findCount', { n: messages.filter(found).length })}</span>}
    </label>
  );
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
  // «Развернуть чат»: на компьютере убирает меню и беседы, выбор помнится
  const wideKey = `ai-wide:${role}`;
  const [wideChat, setWideChat] = useState(() => localStorage.getItem(wideKey) === '1');
  const toggleWide = useCallback(() => setWideChat((was) => { localStorage.setItem(wideKey, was ? '0' : '1'); return !was; }), [wideKey]);
  const [side, setSide] = useState(null); // 'chats' — меню с беседами на телефоне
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

  // Телефон: отправленный вопрос встаёт под шапку и остаётся на месте, ответ растёт под ним. Пустое место снизу держит tailRef.
  const tailRef = useRef(null);
  const holdRef = useRef(false); // держим вопрос сверху, пока человек сам не тронул ленту
  const [unseen, setUnseen] = useState(false); // ответ готов, но до его конца ещё не дочитали
  const lastMessage = messages[messages.length - 1];
  const turn = isLoading || lastMessage?.fresh ? messages.findLastIndex((m) => m.isUser) : -1;
  const holdQuestion = (behavior) => document.querySelector(`[data-msg="${turn}"]`)?.scrollIntoView({ block: 'start', behavior });
  const fitTail = () => {
    const tail = tailRef.current;
    const question = turn >= 0 && document.querySelector(`[data-msg="${turn}"]`);
    if (!tail) return;
    const box = getComputedStyle(tail.parentElement);
    const room = tail.parentElement.clientHeight - parseFloat(box.paddingTop) - parseFloat(box.paddingBottom);
    tail.style.height = question ? `${Math.max(0, room - (tail.offsetTop - question.offsetTop))}px` : '0px';
  };
  useLayoutEffect(() => { if (isPhone) fitTail(); });
  useEffect(() => {
    if (!isPhone || turn < 0) return undefined;
    // клавиатура ушла — окно выросло: место пересчитываем, вопрос остаётся под шапкой
    const size = new ResizeObserver(() => { fitTail(); if (holdRef.current) holdQuestion('auto'); });
    size.observe(tailRef.current.parentElement);
    return () => size.disconnect();
  }, [isPhone, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (atEnd) setUnseen(false); }, [atEnd, messages.length]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (isPhone) {
      if (last?.fresh) { if (!atEnd) setUnseen(true); } // читатель уже в тексте — ленту не двигаем
      else if (last?.isUser && isLoading) { holdRef.current = true; setUnseen(false); holdQuestion(window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'); }
      else messagesEndRef.current?.scrollIntoView({ block: 'end' });
      return;
    }
    // свежий ответ читают с начала: ставим его верх в окно, а не конец длинного листа
    // черновик уже читали — готовый ответ встаёт на его место, ленту не двигаем; о готовности скажет кнопка внизу
    if (last?.fresh && last.drafted) { if (!atEnd) setUnseen(true); }
    else if (last?.fresh) document.querySelector(`[data-msg="${messages.length - 1}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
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
        const { conversationId, autoSend, fresh } = location.state || {};
        const openId = conversationId || (!autoSend && !fresh && list[0]?.id);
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

  const openDoc = (index) => { setDocAt(index); showPanel('doc'); };
  // Панель справа на компьютере открыта сама: документ, а без него — законы ответа или подобранные юристы.
  // Закрыл человек — остаётся закрытой и в следующих беседах; только что составленный документ показываем всегда.
  const offKey = `ai-panel-off:${role}`;
  const showPanel = (k) => { localStorage.removeItem(offKey); setPanel(k); };
  const hidePanel = () => { if (isDesktop) localStorage.setItem(offKey, '1'); setPanel(null); };
  useEffect(() => {
    const at = messages.length - 1;
    const last = messages[at];
    // телефон: лист открыт, пока документ писался — готовый документ встаёт на тот же лист, а не закрывает его
    if (!isDesktop && last?.fresh && last.blocks?.document && panel === 'doc') setDocAt(at);
    if (!isDesktop || isLoadingHistory || !last || last.isUser || last.isError) return;
    const off = localStorage.getItem(offKey);
    if (last.blocks?.document) { setDocAt(at); if (!off || last.fresh) setPanel('doc'); } else if (!off) setPanel(last.sources?.some((x) => x.text && !x.missing) ? 'laws' : matchedLawyers.length ? 'lawyers' : null);
  }, [messages.length, isLoadingHistory, currentConversationId, matchedLawyers.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isLoading && stage?.doc && isDesktop) setPanel('doc'); }, [Boolean(stage?.doc), isLoading]); // eslint-disable-line react-hooks/exhaustive-deps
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

  const openIdRef = useRef(null);
  openIdRef.current = currentConversationId;
  const loadConversationHistory = async (conversationId) => {
    const requestId = ++historyRequestRef.current;
    setIsLoadingHistory(true);
    setHistoryError(null);
    setPanel(null);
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

  const [, relist] = useState(0);
  useNews(() => relist((n) => n + 1)); // беседу убрали или вернули в меню — список чата перерисовывается
  const deleteConversation = (c) => {
    removeChat(c.id, t, { onError: (err) => toast.error(err.response?.data?.error || t('common.error')) });
    if (currentConversationId === c.id) startNewConversation();
  };

  const startNewConversation = () => {
    historyRequestRef.current += 1;
    setIsLoadingHistory(false);
    setCurrentConversationId(null);
    setPanel(null);
    setMessages([]);
    setInputMessage('');
    setCurrentCategory(null);
    setMatchedLawyers([]);
  };

  // Меню открывает беседу дела или новый вопрос, когда человек уже в чате: страница та же, меняется только запись в истории
  const arrived = useRef(location.key);
  useEffect(() => {
    if (arrived.current === location.key) return;
    arrived.current = location.key;
    const { conversationId, fresh } = location.state || {};
    if (conversationId) loadConversationHistory(conversationId);
    else if (fresh) startNewConversation();
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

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
    // беседа началась: обновление страницы вернёт к ней, а не к чистому чату
    if (location.state?.fresh) window.history.replaceState({ ...window.history.state, usr: null }, '');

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
    if (inputRef.current) { inputRef.current.style.height = 'auto'; if (isPhone) inputRef.current.blur(); } // клавиатура уходит — ответу весь экран

    stopRef.current = new AbortController();
    const room = historyRequestRef.current; // пока ИИ думает, человек может открыть другую беседу
    const left = () => room !== historyRequestRef.current;
    const run = { t0: Date.now(), log: [] }; // ход работы: когда сервер сообщил о каждом этапе
    const onStage = (at) => {
      run.log = growLog(run.log, at, Date.now());
      if (at.found) run.found = at.found;
      run.drafted = run.drafted || Boolean(at.draft); // черновик уже читали — итог встаёт на его место без повторного появления
      setStage((was) => ({ ...was, ...at, log: [...run.log] }));
    };
    try {
      const response = await clientService.aiChat.sendMessage(sentMessage, currentConversationId, filesToSend, onStage, stopRef.current.signal);

      if (left()) {
        // ответ уже записан в своей беседе: в чужую ленту не кладём, а если человек вернулся — перечитываем
        loadConversations({ openFirst: false });
        if (response.conversationId && openIdRef.current === response.conversationId) loadConversationHistory(response.conversationId);
        return;
      }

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
        live: !run.drafted && (() => { const b = blocksOf(shapeAnswer(response.message, Array.isArray(response.sources) ? response.sources : []), response.blocks); return !(b.verdict && (b.risks || b.steps || b.clarify || b.deadlines || b.document)); })(),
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
        setAttachedFiles(filesToSend);
      } else if (error?.response?.status === 429) {
        setMessages((prev) => prev.filter((m) => m !== userMessage));
        setInputMessage(sentMessage);
        setAttachedFiles(filesToSend);
        setShowLimitUpsell(true);
      } else if (left()) {
        toast.error(error?.response?.data?.error || t('ai.errorMsg'));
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
  const lastBlocks = lastMessage && !lastMessage.isUser && !lastMessage.isError ? blocksOf(lastMessage.text || '', lastMessage.blocks) : null;
  const asks = Boolean(lastBlocks && (lastBlocks.clarify || askPoints(lastMessage.text).length > 0)); // ИИ ждёт ответа человека
  const armed = inputMessage.trim().length > 0 || attachedFiles.length > 0;

  // ── Раскладка: на компьютере разговор и панель рядом (ширина — в desk.css), иначе разговор на весь экран, панель выдвижная ──
  const wide = isDesktop && wideChat;
  const containerStyle = isDesktop
    ? undefined
    : { display: 'flex', flexDirection: 'column', height: '100%', maxWidth: 760, margin: '0 auto' };
  const chatStyle = isDesktop ? undefined : { ...glassPanel, minHeight: 0, height: '100%', flex: '1 1 auto' };

  // ── Список бесед: в панели на компьютере и в меню на телефоне ──
  const conversationList = (
    <>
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
              ? conversations.filter(notGone).filter((c) => `${c.title || ''} ${c.category || ''} ${c.clientCase?.title || ''}`.toLowerCase().includes(q))
              : conversations.filter(notGone);
            if (filtered.length === 0) {
              return <div style={{ textAlign: 'center', padding: '16px 8px', color: 'var(--text3)', fontSize: 12.5 }}>{t('ai.nothingFound')}</div>;
            }
            const row = (c) => {
              const active = currentConversationId === c.id;
              const title = c.title ? stripMarkdown(c.title) : t('ai.newChat');
              return (
                <SwipeRow key={c.id} className="ai-conv" danger label={t('swipe.remove')} onSwipe={() => deleteConversation(c)}>
                  <button type="button" data-close-menu className="ai-conv-open" title={title} onClick={() => loadConversationHistory(c.id)} aria-current={active ? 'true' : undefined}>
                    <div>{c.clientCase?.title || title}</div>
                    <div>{new Date(c.updatedAt || c.createdAt).toLocaleDateString(document.documentElement.lang || 'ru', { day: 'numeric', month: isDesktop ? 'short' : 'long' })}</div>
                  </button>
                  <button type="button" className="ai-conv-del" onClick={() => deleteConversation(c)} aria-label={`${t('ai.deleteChat')}: ${title}`} title={t('ai.deleteChat')}><DeleteOutline sx={{ fontSize: 18 }} /></button>
                </SwipeRow>
              );
            };
            // беседа, ставшая делом, у клиента лежит в папке дела; поиск находит и её
            const shown = q || lawyerMode ? filtered : filtered.filter((c) => !c.clientCase);
            return <>{shown.length > 0 && !lawyerMode && <div className="ai-conv-group">{t('menu.chats')}</div>}{shown.map(row)}</>;
          })()
        )}
    </>
  );

  // ── Беседы ──
  const conversationsPanel = (
    <section className="ai-chats" aria-label={t('ai.history')}>
      <div className="ai-chats-head">
        {lawyerMode && <button type="button" data-close-menu onClick={startNewConversation} className="ai-new"><Icon name="plus" size={18} />{t('ai.newChat')}</button>}
        {conversations.length > 3 && (
          <label><Icon name="search" size={18} /><input type="search" value={convSearch} onChange={(e) => setConvSearch(e.target.value)} placeholder={t('ai.searchConversations')} aria-label={t('ai.searchConversations')} /></label>
        )}
      </div>
      <div className="ai-chats-list">{conversationList}</div>
    </section>
  );

  // ── Правая панель: лист документа, законы, юристы ──
  const docMessage = messages[docAt]?.blocks?.document ? messages[docAt] : null;
  const docKey = (index) => `ai-paper:${currentConversationId || 'new'}:${index}`;
  const lastLaws = [...messages].reverse().find((m) => !m.isUser && !m.isError)?.sources?.filter((x) => x.text && !x.missing) || [];
  // пока ответ пишется, на открытой вкладке законов уже стоят найденные статьи
  const lawsLive = panel === 'laws' && isLoading && stage?.sources?.length > 0;
  const lawsShown = lawsLive ? stage.sources : lastLaws;
  const liveDoc = isLoading && stage?.doc ? stage.doc : null; // документ пишется: лист открыт с первых секунд
  const tabs = [(docMessage || liveDoc) && ['doc', t('ai.tabDoc')], lawsShown.length > 0 && ['laws', t('ai.lawsCount', { n: lawsShown.length })], !lawyerMode && ['lawyers', t('ai.tabLawyers')]].filter(Boolean);
  const tab = tabs.some(([k]) => k === panel) ? panel : null;
  // Ярлык «ст. N» в последнем ответе открывает статью рядом с текстом; на телефоне и в старых ответах — под ответом
  const citeTo = (n, index) => {
    const at = lastLaws.findIndex((x) => lawNumber(x.ref) === n);
    if (isPhone || at < 0 || messages.slice(index + 1).some((m) => !m.isUser && !m.isError)) return openLaw(n, index);
    setPanel('laws');
    setCited({ at, of: messages.length, n: (cited?.n || 0) + 1 }); // of — к какому ответу относится, n — повторное нажатие снова открывает
  };
  const sidePanel = tab && (
    <aside className="ai-panel">
      {isDesktop && <Splitter key={tab === 'doc'} name={tab === 'doc' ? 'doc' : 'notes'} edge="left" min={340} keep={380} label={t('nav.resize')} />}
      <div className="ai-panel-head">
        <div className="console-tabs" role="tablist">
          {tabs.map(([k, label]) => <button key={k} type="button" role="tab" className="console-tab" aria-selected={tab === k} onClick={() => setPanel(k)}>{label}</button>)}
        </div>
        <button type="button" className="ai-icon" aria-label={t('ai.closePanel')} title={t('ai.closePanel')} onClick={hidePanel}><Icon name="close" size={20} /></button>
      </div>
      <div className={`ai-panel-body ai-laws-live`} role="tabpanel">
        {tab === 'doc' && liveDoc && <DocLive label={liveDoc.label || t('ai.tabDoc')} draft={stage.draft} />}
        {tab === 'doc' && !liveDoc && <DocPaper key={docKey(docAt)} doc={docMessage.blocks.document} text={docMessage.text} storeKey={docKey(docAt)} caseId={dossierOf()?.id} onChange={() => redraw((n) => n + 1)} />}
        {tab === 'laws' && <Found key={lawsLive ? 'live' : `${messages.length}:${cited?.n}`} sources={lawsShown} lang={lawsLive ? 'ru' : langOf([...messages].reverse().find((m) => !m.isUser && !m.isError)?.text)} openAt={!lawsLive && cited?.of === messages.length ? cited.at : 0} />}
        {tab === 'lawyers' && (matchedLawyers.length === 0 ? <>
          <p className="ai-panel-empty">{t('ai.lawyersHint')}</p>
          <button type="button" className="console-btn" onClick={() => navigate('/lawyers')}>{t('nav.findLawyer')}</button>
        </> : <>
          {currentCategory && <p className="ai-panel-empty" style={{ margin: 0 }}>{t('ai.topicPrefix')} «{specLabel(t, currentCategory)}»</p>}
          {matchedLawyers.map((m) => (
            <div key={m.id} className="ai-man">
              <i aria-hidden="true">{initialsOf(m.name)}</i>
              <span><b>{m.name}</b><small>★ {m.rating || '—'}{m.experience ? ` · ${m.experience} ${t('ai.years')}` : ''}{m.isExactMatch ? ` · ${t('ai.recommended')}` : ''}</small></span>
              <button type="button" className="ai-pill" onClick={() => navigate(`/lawyers/${m.id}`)}>{t('ai.book')}</button>
            </div>
          ))}
        </>)}
      </div>
    </aside>
  );
  const chatTitle = conversations.find((c) => c.id === currentConversationId)?.title;

  // ── Chat panel ──
  const chatPanel = (
    <div className="ai-chat" style={chatStyle}>
      {isPhone && (
        <PhoneTop title={messages.length > 0 ? stripMarkdown(conversations.find((c) => c.id === currentConversationId)?.title || t('ai.newChat')) : ''}
          menuOpen={side === 'chats'} onMenu={() => setSide('chats')} onTitle={() => setSheet('chat')} onNew={startNewConversation}
          right={isEmpty ? <span className="aip-right"><NotificationCenter /></span> : undefined /* чат и так новый: вместо «нового чата» — новости от юриста */} />
      )}
      {!isPhone && (
        <div className="ai-bar">
          {finding && messages.length > 6 ? <div className="ai-find">{findField}</div> : <h2>{messages.length > 0 && chatTitle ? stripMarkdown(chatTitle) : ''}</h2>}
          {messages.length > 6 && <button type="button" className="ai-icon" aria-pressed={finding} aria-label={t('ai.findInChat').replace('…', '')} title={t('ai.findInChat').replace('…', '')} onClick={() => { setFind(''); setFinding(!finding); }}><Icon name="search" size={19} /></button>}
          {(wide || !isDesktop) && <button type="button" className="ai-icon" aria-label={t('ai.newChat')} title={t('ai.newChat')} onClick={startNewConversation}><Icon name="edit" size={19} /></button>}
          {!tab && messages.length > 0 && tabs.map(([k, label]) => <button key={k} type="button" className="ai-act" onClick={() => showPanel(k)}>{label}</button>)}
          {messages.length > 0 && <button type="button" className="ai-icon" aria-label={t('ai.savePdf')} title={t('ai.savePdf')} onClick={() => { delete document.documentElement.dataset.printMsg; window.print(); }}><Icon name="print" size={19} /></button>}
          {isDesktop && <button type="button" className="ai-icon" aria-pressed={wide} aria-label={t(wide ? 'ai.narrow' : 'ai.widen')} title={`${t(wide ? 'ai.narrow' : 'ai.widen')} (Ctrl/⌘ + .)`} onClick={toggleWide}><Icon name={wide ? 'fullscreenExit' : 'fullscreen'} size={19} /></button>}
        </div>
      )}
      {/* Messages */}
      <div className="ai-message-region print-sheet" onTouchMove={() => { holdRef.current = false; }} onWheel={() => { holdRef.current = false; }} style={{ flex: 1, overflowY: 'auto', padding: 28, display: 'flex', flexDirection: 'column', gap: 18 }}>
        {/* шапка листа при сохранении беседы в PDF */}
        <p className="print-only" style={{ margin: 0, fontSize: 12 }}>eMaslaXat · {t('ai.title')} · {new Date().toLocaleDateString(document.documentElement.lang || 'ru')} · {t('ai.cautionText')}</p>
        {capabilities?.ai === false && (
          <div role="status" style={{ padding: '12px 14px', borderRadius: 10, background: 'rgba(196,163,90,0.14)', color: 'var(--text2)', fontSize: 13 }}>
            {t('ai.serviceUnavailable')}
          </div>
        )}
        {!online && <div role="status" style={{ padding: '12px 14px', borderRadius: 10, background: 'rgba(176,112,112,0.10)', color: 'var(--error)', fontSize: 13 }}>{t('ai.offline')}</div>}
        {isEmpty && isPhone && (
          <div className="aip-hello">
            <div><Logo markOnly height={44} style={{ margin: '0 auto' }} /><h1>{firstName ? t('ai.helloName', { name: firstName }) : t('ai.hello')}</h1><p>{t('ai.welcomeSub')}</p></div>
            <ul>{t(lawyerMode ? 'ai.examplesLawyer' : 'ai.examples').map((q) => <li key={q}><button type="button" onClick={() => draft(q)}>{q}</button></li>)}</ul>
          </div>
        )}
        {isEmpty && !isPhone && (
          <div style={{ textAlign: 'center', marginBottom: 6, marginTop: 'auto' }}>
            <Logo markOnly height={40} style={{ margin: '0 auto 14px' }} />
            <h1 className="ai-hello">{firstName ? t('ai.helloName', { name: firstName }) : t('ai.hello')}</h1>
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
        {(messages.some((m) => m.pinned) || (isPhone && messages.length > 6 && finding)) && (
          <div className="ai-pins">
            {isPhone && messages.length > 6 && finding && findField}
            {messages.map((m, index) => m.pinned && (
              <button key={index} type="button" onClick={() => document.querySelector(`[data-msg="${index}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>
                {sentencesOf(stripMarkdown(m.text))[0]}
              </button>
            ))}
          </div>
        )}
        {messages.map((m, index) => {
          const sources = Array.isArray(m.sources) ? m.sources : [];
          // вопросы перед документом: карточка живёт, пока на неё не ответили; ответ в ленте — одна свёрнутая строка
          const qs = (x) => (!x || x.isUser ? null : x.blocks?.clarify?.questions?.length ? x.blocks.clarify : null);
          if (qs(m) && index < messages.length - 1) return null;
          if (m.isUser && qs(messages[index - 1]) && m.text !== qs(messages[index - 1]).skip) {
            return (
              <details key={index} data-msg={index} className="ai-answered" style={{ opacity: found(m) ? 1 : 0.3 }}>
                <summary>{t('ai.youAnswered')}: {answersOf(m.text).join(' · ')}</summary>
                <p>{m.text}</p>
              </details>
            );
          }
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
              <div {...(isPhone && { role: 'button', tabIndex: 0, 'aria-haspopup': 'dialog', onClick: () => setSheet(index), onKeyDown: (e) => { if (e.key === 'Enter') setSheet(index); } })} style={{ background: 'var(--accent)', color: 'var(--on-accent)', padding: '13px 17px', borderRadius: '12px 12px 4px 12px', fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {m.files?.length ? m.text.split('\n\n📎 ')[0] : m.text.replace('\n\n📎 ', '\n\n')}
              </div>
            </div>
          ) : (
            <div key={index} data-msg={index} className={qs(m) ? 'ai-msg ai-asking' : 'ai-msg'} style={{ alignSelf: 'flex-start', width: '100%', maxWidth: 800, display: 'flex', gap: 10, opacity: found(m) ? 1 : 0.3 }}>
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
                  <div className={`ai-answer${m.fresh && !m.drafted ? ' ai-fresh' : ''}${m.drafted ? ' ai-settled' : ''}`} style={{ fontSize: 16, lineHeight: 1.6, color: 'var(--text)', wordBreak: 'break-word' }}>
                    {/* у свежего ответа ход работы свой, у ответа из истории — сохранённый сервером */}
                    {(m.trace || m.blocks?.trace) && <Trace trace={m.trace || m.blocks.trace} />}
                    {(() => {
                      const shaped = shapeAnswer(m.text, sources);
                      const props = { text: accent(radarWords(shaped, t('ai.radar'))), cites: sources.filter((x) => !x.missing).map((x) => lawNumber(x.ref)).filter(Boolean), onCite: (n) => citeTo(n, index) };
                      // текст сообщения повторяет те же вопросы — показываем только карточку
                      if (qs(m)) return <Questions clarify={qs(m)} lang={langOf(m.text)} onSend={isLoading ? () => {} : (text) => handleSendMessage(text)} />;
                      return m.live
                        ? <LiveText {...props} follow={!isPhone} onDone={() => setMessages((list) => list.map((x) => (x === m ? { ...x, live: false } : x)))} />
                        : (() => {
                          // лист с ячейками — когда у ответа есть вывод; иначе (старые и нестандартные ответы) обычный текст
                          const blocks = blocksOf(shaped, m.blocks);
                          if (!blocks.verdict) return <MarkdownMessage {...props} />;
                          // пока в документе есть пустые места, это черновик, а не «готово»
                          if (blocks.document && leftIn(m.text, docKey(index)) > 0) blocks.verdict = blocks.verdict.replace(/^(Готово|Тайёр|Tayyor|Done|Ready)(?=[\s:.,!])/i, t('ai.draftWord', {}, langOf(m.text)));
                          if (blocks.why) blocks.why = radarWords(blocks.why, t('ai.radar'));
                          const last = index === messages.length - 1;
                          return <AnswerSheet blocks={blocks}
                            paper={blocks.document && <>
                              <DocRow doc={blocks.document} text={m.text} left={leftIn(m.text, docKey(index))} open={tab === 'doc' && docAt === index} onOpen={() => openDoc(index)} />
                              {docSheet(m.text).notes && <div className="ai-sheet-notes"><MarkdownMessage text={docSheet(m.text).notes} cites={[]} /></div>}
                            </>}
                            md={{ cites: props.cites, onCite: props.onCite }} lang={langOf(m.text)} onOption={last && !isLoading ? (o) => handleSendMessage(o) : undefined} onBook={lawyerMode ? undefined : (spec) => (spec || m.category ? handleBookByTopic(spec || m.category) : navigate('/lawyers'))}
                            key={currentConversationId || 'new'} doneKey={currentConversationId ? `ai-steps:${currentConversationId}:${index}` : undefined}
                            onDraft={lawyerMode ? undefined : (kind) => navigate(`/draft?kind=${kind}`)}
                            onType={() => inputRef.current?.focus()}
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
                  ) : isDesktop && index === messages.length - 1 && !sources.some((x) => x.active === false) ? null : (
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
                {/* готовый следующий шаг от ИИ: нажатие отправляет его обычным сообщением в ту же беседу */}
                {index === messages.length - 1 && !isLoading && !m.live && lastBlocks?.next && (
                  <button type="button" className="ai-next" onClick={() => handleSendMessage(lastBlocks.next)}><span>{lastBlocks.next}</span><ArrowForwardRounded sx={{ fontSize: 18 }} /></button>
                )}
                {/* предложение следующего шага: согласие и отказ одной заметности; отказ держим до конца беседы и в ИИ не шлём */}
                {index === messages.length - 1 && !isLoading && !m.live && lastBlocks?.offer && offerOff !== (currentConversationId || 'new') && !(lawyerMode && lastBlocks.offer.kind === 'lawyer') && (
                  <div className="ai-offer">
                    {lastBlocks.offer.known && <p>{lastBlocks.offer.known}</p>}
                    <button type="button" className="ai-next" onClick={() => {
                      const { kind, label } = lastBlocks.offer;
                      if (kind === 'lawyer') return m.category ? handleBookByTopic(m.category) : navigate('/lawyers');
                      if (kind === 'deadline') return navigate(`${lawyerMode ? '/lawyer/calc' : '/calc'}${lastBlocks.offer.date ? `?date=${lastBlocks.offer.date}` : ''}`); // срок ставится в напоминания дела из калькулятора
                      return handleSendMessage(label);
                    }}><span>{lastBlocks.offer.label}</span><ArrowForwardRounded sx={{ fontSize: 18 }} /></button>
                    <button type="button" className="ai-next" onClick={() => setOfferOff(currentConversationId || 'new')}><span>{lastBlocks.offer.decline || t('ai.offerDecline')}</span></button>
                    {lastBlocks.offer.kind === 'deadline' && <small>{t('ai.offerDeadlineNote')}</small>}
                  </div>
                )}
                {!m.isError && !m.live && (
                  <div className="ai-actions" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 20px', marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    {m.category && !lawyerMode && !m.blocks?.lawyer && ( // причину и кнопку уже показал лист ответа
                      <button
                        onClick={() => handleBookByTopic(m.category)}
                        disabled={bookingLoadingCat !== null}
                        // главное действие на листе одно: если ИИ предложил готовый шаг, запись к юристу стоит тихой ссылкой
                        className={m.blocks?.action || m.blocks?.next ? 'ai-pill' : 'console-btn primary'} style={m.blocks?.action || m.blocks?.next ? undefined : { minHeight: 40 }}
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
                    {!isPhone && index === messages.length - 1 && messages[index - 1]?.isUser && (
                      <button className="ai-pill" onClick={() => draft(messages[index - 1].text.split('\n\n📎')[0])}>{t('ai.askAgain')}</button>
                    )}
                    {isPhone ? <PhoneActions
                      copied={copiedMessageIndex === index} helpful={m.helpful} canRate={Boolean(currentConversationId)}
                      onCopy={() => handleCopyMessage(m.text, index)}
                      onRate={(yes) => { rate(m, yes); if (!yes && index === messages.length - 1 && messages[index - 1]?.isUser) draft(messages[index - 1].text.split('\n\n📎')[0]); }}
                      onMore={() => setSheet(index)}
                    /> : <>
                    <button
                      onClick={() => handleCopyMessage(m.text, index)}
                      className="ai-act" style={copiedMessageIndex === index ? { color: 'var(--success)' } : undefined}
                    >
                      {copiedMessageIndex === index ? t('ai.copied') : t('ai.copy')}
                    </button>
                    {!lawyerMode && <button onClick={() => navigate('/portfolio')} className="ai-act">{t('ai.saveToPortfolio')}</button>}
                    <details className="ai-more">
                      <summary className="ai-act">{t('ai.more')}</summary>
                      <div>
                        <button onClick={() => printOne(index)} className="ai-act">{t('ai.printOne')}</button>
                        {currentConversationId && <button type="button" className="ai-act" aria-pressed={Boolean(m.pinned)} onClick={() => rate(m, !m.pinned, 'pinned')}>{t(m.pinned ? 'ai.pinned' : 'ai.pin')}</button>}
                      </div>
                    </details>
                    {currentConversationId && (
                      <span className="ai-rate">
                        <span>{t('ai.helpedAsk')}</span>
                        <button type="button" aria-pressed={m.helpful === true} onClick={() => rate(m, true)}>{t('ai.yes')}</button>
                        <button
                          type="button"
                          aria-pressed={m.helpful === false}
                          // не помогло — сразу возвращаем вопрос в поле, чтобы спросить иначе
                          onClick={() => { rate(m, false); if (index === messages.length - 1 && messages[index - 1]?.isUser) draft(messages[index - 1].text.split('\n\n📎')[0]); }}
                        >{t('ai.no')}</button>
                      </span>
                    )}
                    </>}
                  </div>
                )}
                {/* что обычно спрашивают следом: одно нажатие вместо набора на телефоне */}
                {isPhone && !m.isError && !m.live && !isLoading && index === messages.length - 1 && !asks && !lastBlocks?.document && !lastBlocks?.next && !lastBlocks?.offer && (
                  <div className="aip-next">{t('ai.followUps').filter((q) => !messages.some((x) => x.isUser && x.text === q)).map((q) => <button key={q} type="button" onClick={() => handleSendMessage(q)}>{q}<ArrowUpwardRounded sx={{ fontSize: 18 }} /></button>)}</div>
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
        {isLoading && <Thinking compact={isPhone || Boolean(stage?.draft) || Boolean(liveDoc)} writing={Boolean(stage?.draft)} stage={stage?.stage} found={stage?.found} sources={lawsLive ? undefined : stage?.sources} log={stage?.log} understood={stage?.understood} onWrong={() => stopRef.current?.abort()} files={messages[messages.length - 1]?.files?.length > 0} />}

        {/* короткий режим: черновик растёт тем же листом — вывод первым, риски и шаги следом; до сверки он помечен */}
        {liveDoc && (
          <div className="ai-msg" style={{ alignSelf: 'flex-start', width: '100%', maxWidth: 800, paddingLeft: 32 }}>
            <p className="ai-doc-say">{t('ai.docSay', { name: (liveDoc.label || t('ai.tabDoc')).toLowerCase() })}</p>
            <DocRow doc={{ filename: liveDoc.label, live: true }} body={sheetBody(stage.draft || '')} open={tab === 'doc'} onOpen={() => setPanel('doc')} />
          </div>
        )}
        {isLoading && stage?.draft && !liveDoc && (() => {
          // порция может оборваться посреди слова («ГК Р») — недописанное слово придерживаем до следующей порции
          // «Понял так» уже стоит над черновиком — из текста эту строку убираем
          const written = stage.understood ? splitHeard(stage.draft).text : stage.draft;
          if (!written.trim()) return null;
          const shaped = shapeAnswer(written.replace(/[\p{L}\p{N}]+$/u, ''), []);
          const blocks = blocksOf(shaped);
          return (
            <div className="ai-msg ai-draft" aria-live="off" style={{ alignSelf: 'flex-start', width: '100%', maxWidth: 800, display: 'flex', gap: 10 }}>
              <span className="ai-av" aria-hidden="true" style={{ flexShrink: 0, marginTop: 14 }}><Logo markOnly height={22} /></span>
              <div style={{ flex: 1, minWidth: 0, padding: '12px 0 0' }}>
                <div className="ai-answer" style={{ fontSize: 16, lineHeight: 1.6, color: 'var(--text)', wordBreak: 'break-word' }}>
                  {blocks.verdict ? <AnswerSheet blocks={blocks} md={{ cites: [] }} lang={langOf(stage.draft)} /> : <MarkdownMessage text={shaped} cites={[]} />}
                  {isPhone && <span className="ai-caret" aria-hidden="true" />}<p className="ai-draft-note">{t('ai.draftNote')}</p>
                </div>
              </div>
            </div>
          );
        })()}


        <div ref={messagesEndRef} />
        {isPhone && <div ref={tailRef} aria-hidden="true" className="aip-tail" />}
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
        {!isPhone && unseen && !atEnd && <button type="button" className="ai-ready" onClick={scrollToBottom}><span role="status">{t('ai.answerReady')}</span><ArrowDownwardRounded sx={{ fontSize: 18 }} /></button>}
        {isPhone && <>
          <input ref={cameraRef} type="file" accept="image/jpeg,image/png" capture="environment" style={{ display: 'none' }} onChange={handleFileSelect} />
          <input ref={photoRef} type="file" multiple accept="image/jpeg,image/png" style={{ display: 'none' }} onChange={handleFileSelect} />
          {!atEnd && messages.length > 0 && <button type="button" className={unseen ? 'aip-end wide' : 'aip-end'} aria-label={unseen ? undefined : t('ai.toEnd')} onClick={() => { holdRef.current = false; scrollToBottom(); }}>
            {unseen && <span role="status">{t(asks ? 'ai.hasQuestion' : 'ai.answerReady')}</span>}<ArrowDownwardRounded sx={{ fontSize: 20 }} />
          </button>}
        </>}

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
              style={{ background: 'var(--accent)', border: 'none', color: 'var(--on-accent)', fontSize: 13, fontWeight: 500, letterSpacing: 0, padding: '11px 26px', borderRadius: 22, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              {t('ai.stop')}
            </button>
          </div>
        )}

        {/* Input row */}
        <div className={isPhone && !isEmpty && !armed && !voiceOn ? 'ai-field slim' : 'ai-field'} style={{ display: 'flex', alignItems: 'flex-end', gap: 8, background: 'var(--canvas)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)', padding: '5px 6px 5px 8px' }}>
          <button
            onClick={() => (isPhone ? setSheet('add') : fileInputRef.current?.click())}
            aria-label={t(isPhone ? 'ai.addTitle' : 'ai.attachFile')}
            disabled={capabilities?.ai === false}
            title={t('ai.attachFile')}
            style={{ background: 'transparent', border: 'none', color: 'var(--text3)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', width: 36, height: 36, borderRadius: 'var(--radius)' }}
          >
            {isPhone ? <Add sx={{ fontSize: 22 }} /> : <AttachFileOutlined sx={{ fontSize: 20 }} />}
          </button>
          <textarea
            ref={inputRef}
            className="ai-input"
            value={inputMessage}
            // поле растёт вместе с текстом; пока ИИ отвечает, следующий вопрос уже можно набирать
            onChange={(e) => { setInputMessage(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${Math.min(e.target.scrollHeight, 146)}px`; }}
            onKeyDown={handleKeyDown}
            placeholder={t(isPhone && !isEmpty ? (isLoading ? 'ai.nextQuestion' : 'ai.writeQuestion') : isLoading ? 'ai.placeholderBusy' : 'ai.placeholder')}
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
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: voiceOn ? 'var(--on-accent)' : 'var(--text3)', cursor: 'pointer',
            }}
          >
            <MicNoneOutlined sx={{ fontSize: 20 }} />
          </button>
          <button
            onClick={isLoading ? () => stopRef.current?.abort() : handleSendMessage}
            aria-label={t(isLoading ? 'ai.stop' : 'ai.send')}
            title={t(isLoading ? 'ai.stop' : 'ai.send')}
            disabled={!isLoading && (!armed || capabilities?.ai === false || !online)}
            className={`send-btn${armed && !isLoading ? ' armed' : ''}${isPhone && !armed && !isLoading ? ' idle' : ''}`}
            style={{
              background: 'var(--accent)', border: 'none', width: 36, height: 36, borderRadius: 'var(--radius)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#FFFFFF',
              cursor: armed || isLoading ? 'pointer' : 'default', opacity: armed || isLoading ? 1 : 0.55,
            }}
          >
            {isLoading ? <StopOutlined sx={{ fontSize: 20 }} /> : isPhone ? <ArrowUpwardRounded sx={{ fontSize: 22 }} /> : <SendOutlined sx={{ fontSize: 18 }} />}
          </button>
        </div>
        {/* Честно о хранении: что остаётся у нас и как это стереть */}
        {/* одна тихая строка; обещание о данных не убрано — раскрывается по нажатию */}
        {!isPhone && <div className="ai-hint">
          <span>{t('ai.keysHint')} ·</span>
          <details className="ai-store"><summary>{t('ai.storeHow')}</summary>{t('ai.storeNote')}</details>
        </div>}
      </div>
    </div>
  );

  // ── Телефон: меню слева и листы снизу ──
  const picked = typeof sheet === 'number' ? messages[sheet] : null;
  const asked = picked?.isUser ? picked : null;
  const askedText = asked?.text.split('\n\n📎')[0] || '';
  const about = picked && !picked.isUser ? picked : null;
  const phoneLayer = isPhone && (
    <>
      <PhoneMenu open={side === 'chats'} onOpen={() => setSide('chats')} onClose={() => setSide(null)} role={role} active={lawyerMode ? '/lawyer/ai' : '/ai-chat'} search={convSearch} onSearch={setConvSearch}>
        <div onClick={(e) => { if (e.target.closest('.ai-conv button:not(.ai-conv-del)')) setSide(null); }}>{conversationList}</div>
      </PhoneMenu>
      <PhoneSheet open={sheet === 'add'} onClose={() => setSheet(null)} label={t('ai.addTitle')}
        tiles={[
          { icon: 'camera', label: t('ai.addCamera'), onClick: () => cameraRef.current?.click() },
          { icon: 'image', label: t('ai.addPhoto'), onClick: () => photoRef.current?.click() },
          { icon: 'document', label: t('ai.addFile'), onClick: () => fileInputRef.current?.click() },
        ]}
        rows={[
          { icon: 'edit', label: t('ai.askDocument'), onClick: () => draft(t('ai.askDocumentDraft')) },
          !lawyerMode && { icon: 'gavel', label: t('nav.findLawyer'), onClick: () => navigate('/lawyers') },
          { icon: 'calendar', label: t('nav.calc'), onClick: () => navigate(lawyerMode ? '/lawyer/calc' : '/calc') },
        ]} />
      <PhoneSheet open={sheet === 'chat'} onClose={() => setSheet(null)} label={t('ai.history')} note={t('ai.storeNote')}
        rows={[
          messages.length > 6 && { icon: 'search', label: t('ai.findInChat').replace('…', ''), onClick: () => { setFind(''); setFinding(!finding); }, on: finding },
          matchedLawyers.length > 0 && !lawyerMode && { icon: 'gavel', label: `${t('ai.matchedLawyers')} (${matchedLawyers.length})`, onClick: () => setPanel('lawyers') },
          { icon: 'print', label: t('ai.savePdf'), onClick: () => { delete document.documentElement.dataset.printMsg; setTimeout(() => window.print(), 300); } },
          currentConversationId && { icon: 'trash', danger: true, label: t('ai.deleteChat'), onClick: () => deleteConversation(conversations.find((c) => c.id === currentConversationId)) },
        ]} />
      <PhoneSheet open={Boolean(asked)} onClose={() => setSheet(null)} label={t('ai.yourQuestion')} note={askedText.length > 160 ? askedText : undefined}
        rows={asked ? [
          !isLoading && { icon: 'edit', label: t('ai.editQuestion'), onClick: () => draft(askedText) },
          { icon: 'copy', label: t('ai.copy'), onClick: () => navigator.clipboard.writeText(askedText).then(() => toast.success(t('ai.copied'))) },
        ] : []} />
      <PhoneSheet open={Boolean(about)} onClose={() => setSheet(null)} label={t('ai.more')}
        rows={about ? [
          currentConversationId && { icon: 'pin', label: t(about.pinned ? 'ai.pinned' : 'ai.pin'), on: Boolean(about.pinned), onClick: () => rate(about, !about.pinned, 'pinned') },
          !lawyerMode && { icon: 'save', label: t('ai.saveToPortfolio'), onClick: () => navigate('/portfolio') },
          { icon: 'print', label: t('ai.printOne'), onClick: () => setTimeout(() => printOne(sheet), 300) },
        ] : []} />
    </>
  );

  return (
    <GlassShell active={lawyerMode ? '/lawyer/ai' : '/ai-chat'} focus={wide || Boolean(isDesktop && !roomy && tab)} side={isPhone ? undefined : conversationsPanel} bare={isPhone} title={t('ai.title')} subtitle={t(lawyerMode ? 'ai.subtitleLawyer' : 'ai.subtitle')} role={role}>
      <div ref={pageRef} className={`ai-page${isPhone ? ' aip' : ''}${isDesktop ? ' ai-desk' : ''}${isDesktop && tab ? (tab === 'doc' ? ' with-doc' : ' with-notes') : ''}`} style={containerStyle}>
        {chatPanel}
        {isDesktop ? sidePanel : <Drawer anchor="right" open={Boolean(tab)} onClose={() => setPanel(null)} PaperProps={{ className: 'ai-drawer' }}>{sidePanel}</Drawer>}
      </div>
      {isPhone && phoneLayer}
      <AILimitUpsell
        open={showLimitUpsell}
        onClose={() => setShowLimitUpsell(false)}
        onUpgraded={() => setShowLimitUpsell(false)}
      />
      <BookingModal
        open={Boolean(bookingLawyer)}
        onClose={() => setBookingLawyer(null)}
        lawyer={bookingLawyer || {}}
        caseId={dossierOf()?.id}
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
.ai-hello{margin:0 0 8px;font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:1.2;font-weight:400;color:var(--text)}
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
/* нить и узлы радара нарисованы фоном, а фон в печать не идёт — просим печатать как на экране */
.ai-risk::before,.ai-risk p::before{-webkit-print-color-adjust:exact;print-color-adjust:exact;animation:none !important}
.ai-num{color:var(--text) !important}
.ai-num::before{background:none !important;box-shadow:none !important;border:1px solid var(--text2)}
}
.ai-pins{position:sticky;top:-28px;margin:-28px -28px 0;z-index:2;display:grid;gap:2px;padding:8px 28px;background:var(--surface);border-bottom:1px solid var(--border)}
.ai-pins label,.ai-find label{display:flex;align-items:center;gap:10px;font-size:12px;color:var(--text3)}
.ai-find{flex:1;min-width:0}.ai-find label{max-width:420px;white-space:nowrap}
.ai-message-region [data-msg]{scroll-margin-top:56px}
:root:root .glass-shell-sheet .ai-pins input,:root:root .glass-shell-sheet .ai-find input{flex:1;min-width:0;font:inherit;font-size:13px;color:var(--text);background:none !important;border:0 !important;border-bottom:1px solid var(--border) !important;border-radius:0;box-shadow:none !important;padding:4px 0;outline:0}
:root:root .glass-shell-sheet .ai-pins input:focus,:root:root .glass-shell-sheet .ai-find input:focus{border-bottom-color:var(--accent) !important}
.ai-pins button{font:inherit;font-size:12.5px;text-align:left;color:var(--text2);background:none;border:0;border-left:2px solid var(--accent);padding:3px 0 3px 10px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ai-pins button:hover{color:var(--text)}
.ai-rate{display:inline-flex;flex-wrap:wrap;gap:0 14px;margin-left:auto}.ai-rate>span{font-size:12px;color:var(--text3);align-self:center}.ai-more{position:relative}.ai-more>summary{list-style:none;display:inline-flex;align-items:center}.ai-more>summary::-webkit-details-marker{display:none}.ai-more>div{position:absolute;z-index:3;bottom:100%;left:-12px;display:grid;min-width:150px;padding:4px 12px;background:var(--surface);border:1px solid var(--border);border-radius:8px;box-shadow:0 6px 20px rgba(30,20,10,.12)}.ai-more>div>button{text-align:left}.ai-rate button{white-space:nowrap}
.ai-rate button{font:inherit;font-size:12px;color:var(--text3);background:none;border:0;padding:6px 0;cursor:pointer;border-bottom:1px solid transparent}
.ai-rate button:hover{color:var(--text)}
.ai-rate button[aria-pressed="true"]{color:var(--accent-dark);font-weight:600;border-bottom-color:var(--accent)}
.ai-field:focus-within{border-color:var(--accent) !important}
@media(min-width:601px){:root:root .ai-field button{min-width:36px !important;min-height:36px !important}}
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
@media(prefers-reduced-motion:reduce){.ai-found li{animation:none}}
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
.ai-sheet{font-size:16px;line-height:1.65}
.ai-answer .ai-sheet p:not(.md p){margin:0}
.ai-verdict{font-size:1.06em;line-height:1.55;font-weight:600;margin-bottom:14px;text-wrap:pretty}
.ai-verdict strong{font-weight:inherit}
.ai-sheet .ai-verdict.long{font-size:1.06em;line-height:1.55;font-weight:500}.ai-verdict.long strong{font-weight:700}
.ai-why{margin-bottom:22px}
.ai-cell{border-top:1px solid var(--border);padding:20px 0}
.ai-cell h3{margin:0 0 12px;font-size:16px;font-weight:600;color:var(--text)}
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
.ai-risk p.ai-act{color:var(--text);font-size:inherit;line-height:inherit;font-weight:500}
.ai-risk[data-level=low]:not(:has(p)) b{font-weight:400}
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
/* на страницах ИИ нижней командной строки нет — место под неё отдаём чату */
@media(max-width:1023px){.screen:has(.ai-page){padding:8px 8px calc(8px + env(safe-area-inset-bottom)) !important}}
.ai-hint{display:flex;flex-wrap:wrap;gap:0 5px;margin:6px 4px 0;font-size:11.5px;line-height:1.45;color:var(--text3)}.ai-store[open]{flex-basis:100%}.ai-store summary{display:inline;cursor:pointer;list-style:none;text-decoration:underline dotted;text-underline-offset:3px}.ai-store summary::-webkit-details-marker{display:none}.ai-store summary:hover{color:var(--text2)}.ai-store[open] summary{display:block;margin-bottom:2px}
.ai-alldone{display:flex;flex-wrap:wrap;align-items:center;gap:4px 18px;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);font-size:14px;color:var(--text2);animation:aiIn .35s ease both}
.ai-alldone span{flex:1 1 220px}
.ai-num::before{content:"";position:absolute;inset:3px;background:var(--accent);transform:rotate(45deg);z-index:-1}
.ai-steps dl{margin:6px 0 0;display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;font-size:15px}
.ai-steps dt{color:var(--text3)}.ai-steps dd{margin:0}
.ai-deadline{display:flex;gap:14px}.ai-deadline+.ai-deadline{margin-top:12px}
.ai-deadline>i{animation:stageLoop .7s cubic-bezier(.34,1.4,.64,1) .3s both;flex:none;width:26px;height:26px;margin-top:1px;border:1.5px solid var(--accent);border-radius:50%;display:grid;place-items:center}
.ai-deadline>i::before{content:"";width:9px;height:9px;background:var(--accent);transform:rotate(45deg)}
.ai-deadline b{display:block;font-size:18px;line-height:1.3;font-weight:600}
.ai-sheet .ai-ask{font-size:16px;font-weight:600;margin-bottom:12px}
.ai-asking .ai-actions,.ai-asking .ai-guide{display:none !important}
.ai-questions{display:grid;gap:18px}.ai-questions fieldset{margin:0;padding:0;border:0;min-width:0;display:grid;gap:10px}.ai-questions legend{padding:0;margin-bottom:10px}
:root:root .glass-shell-sheet .ai-questions input,.ai-questions input{width:100%;min-height:44px;font:inherit;font-size:16px;color:var(--text);background:none !important;border:0 !important;border-bottom:1px solid var(--border-strong) !important;border-radius:0;box-shadow:none !important;padding:6px 0;outline:0}
:root:root .glass-shell-sheet .ai-questions input:focus,.ai-questions input:focus{border-bottom-color:var(--accent) !important}
.ai-questions .ai-options button[aria-pressed="true"]{background:var(--nav-active);border-color:var(--accent)}
.ai-questions-send{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px}
.ai-answered{align-self:flex-end;max-width:70%;font-size:13.5px;color:var(--text2)}.ai-answered summary{cursor:pointer;list-style:none;min-height:36px;display:flex;align-items:center;justify-content:flex-end;text-align:right}.ai-answered summary::-webkit-details-marker{display:none}.ai-answered summary:hover{color:var(--text)}.ai-answered p{margin:6px 0 0;white-space:pre-wrap;text-align:right;color:var(--text)}
.ai-offer{display:flex;flex-wrap:wrap;align-items:center;gap:0 10px;margin-top:14px}.ai-offer p,.ai-offer small{flex-basis:100%;margin:0;font-size:13.5px;color:var(--text2)}.ai-offer small{margin-top:6px;font-size:12.5px;color:var(--text3)}.ai-offer .ai-next{margin:8px 0 2px}
.ai-options{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.ai-options button{font:inherit;font-weight:600;min-height:44px;padding:10px 16px;text-align:left;color:var(--accent-dark);background:color-mix(in srgb,var(--surface) 70%,transparent);border:1px solid var(--sheet-brd);box-shadow:inset 0 1px 0 rgba(255,255,255,.08),inset 0 1px 2px rgba(0,0,0,.06);border-radius:var(--radius);cursor:pointer;transition:background .2s,border-color .2s}
.ai-options button:hover:not(:disabled),.ai-options button:focus-visible{background:var(--nav-active);border-color:var(--accent);outline:none}
.ai-options button:disabled{cursor:default;opacity:.6}
@media(max-width:600px){.ai-options{grid-template-columns:1fr}}
.ai-knot{display:block;flex:none;align-self:flex-start;width:24px;height:24px;margin-top:-2px}
.ai-knot svg{overflow:visible}
.ai-knot .logo-lawyer path{stroke-dasharray:100;animation:aiWeave 2.4s cubic-bezier(.6,0,.3,1) infinite}
@keyframes aiWeave{0%{stroke-dashoffset:100}45%,60%{stroke-dashoffset:0}100%{stroke-dashoffset:-100}}
.ai-caret{display:inline-block;width:7px;height:7px;margin-left:2px;background:var(--accent);transform:rotate(45deg);animation:pulse 1s infinite}
.ai-answer em{color:var(--text2)}
textarea.ai-input::placeholder{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
@media(max-width:600px){.ai-pins{top:-14px;margin:-14px -10px 0;padding:6px 10px}.ai-thinking{max-width:100%}}
@media(prefers-reduced-motion:reduce){.ai-clarify,.ai-trace-steps>li,.ai-trace-steps>li.now::before,.ai-files li,.ai-knot .logo-lawyer path,.ai-caret,.ai-thinking p b,.ai-thinking .thread-stages>.now,.ai-actions,.ai-guide,.ai-msg .law-src,.ai-sheet>*,.ai-alldone,.ai-answer ol.ai-steps>li,.ai-steps>li::before,.ai-risk::before,.ai-deadline>i,.ai-examples li{animation:none}.ai-examples button{transition:none}}
/* пока написан один вывод — ромб в конце строки: текст ещё идёт */
.ai-draft .ai-verdict:only-child::after{content:'';display:inline-block;width:7px;height:7px;margin-left:6px;background:var(--accent);transform:rotate(45deg);animation:pulse 1s infinite}@media(prefers-reduced-motion:reduce){.ai-draft .ai-verdict:only-child::after{animation:none}}
.ai-next{display:inline-flex;align-items:center;gap:10px;max-width:100%;min-height:44px;margin:16px 0 2px;padding:9px 16px;font:inherit;font-size:15px;font-weight:600;line-height:1.35;text-align:left;color:var(--accent-dark);background:var(--nav-active);border:0;border-radius:14px;cursor:pointer}.ai-next>span{min-width:0;overflow-wrap:anywhere}.ai-next svg{flex:none;transition:transform .2s}.ai-next:hover svg{transform:translateX(3px)}.ai-next:focus-visible{outline:2px solid var(--accent);outline-offset:2px}@media(prefers-reduced-motion:reduce){.ai-next svg{transition:none}}
.ai-ready{align-self:center;display:inline-flex;align-items:center;gap:6px;margin:0 0 8px;padding:6px 14px;font:inherit;font-size:13px;font-weight:600;color:var(--accent-dark);background:var(--surface);border:1px solid var(--border-strong);border-radius:999px;cursor:pointer}.ai-advice{margin:0 0 14px;padding-left:14px;border-left:2px solid var(--accent)}.ai-advice p:last-child{margin-bottom:0}.ai-answer .ai-sheet p.ai-understood:not(.md p){margin:0 0 10px}.ai-understood,.ai-note{margin:0 0 10px;font-size:13.5px;line-height:1.5;color:var(--text2)}.ai-note{margin:14px 0 0}.ai-do{margin-top:16px;min-height:44px;text-align:left}.ai-why .ai-h{margin:0 0 6px}.ai-options button[aria-pressed="true"]{border-color:var(--accent);color:var(--accent-dark)}.ai-draft-note{margin:14px 0 0;font-size:12.5px;color:var(--text3)}.ai-draft button{pointer-events:none}
.ai-conv-del:hover{color:var(--error)}@media(max-width:600px){.ai-message-region{padding:14px 10px !important;gap:12px !important}.ai-msg{max-width:100% !important}.ai-av{display:none !important}.ai-composer{position:sticky;bottom:0;padding:10px max(10px,env(safe-area-inset-right)) calc(10px + env(safe-area-inset-bottom)) max(10px,env(safe-area-inset-left)) !important}.ai-composer button{min-width:44px !important;min-height:44px !important}.ai-pill,.ai-act,.ai-rate button{min-height:44px}}`}</style>
    </GlassShell>
  );
};

export default AIChatPageGlass;
