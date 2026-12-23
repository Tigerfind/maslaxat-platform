import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { Drawer, useMediaQuery } from '@mui/material';
import { toast } from 'react-toastify';
import { SendOutlined, StopOutlined, AttachFileOutlined, MicNoneOutlined, DescriptionOutlined, CloseOutlined, GavelOutlined, DeleteOutline, Add, ArrowUpwardRounded, ArrowForwardRounded, ArrowDownwardRounded } from '../../components/UI/iconSet';
import clientService from '../../services/clientService';
import PendingPromo from '../../components/PendingPromo'; // на телефоне у чата своя разметка (bare)
import GlassShell from '../../components/GlassKit/GlassShell';
import NotificationCenter from '../../components/UI/NotificationCenter';
import AILimitUpsell from '../../components/AILimitUpsell';
import BookingModal from '../../components/BookingModal';
import LawSources from '../../components/LawSources';
import { calcLink, decisionHint } from '../Tools/calcMath';
import AnswerSheet from './AnswerSheet';
import ChatStyles from './ChatStyles';
import Questions, { AskDock, answersOf, introOf } from './Questions';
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
import { MemoryOffer, Remembered } from '../../components/AI/Memory';
import { AiConsentOff } from '../../components/AiConsent/AiConsent';
import Camel, { CamelSeat, SheetMark } from './Camel';
import Thinking, { Found, Trace, growLog } from './Thinking';
import ClarifyForm from './ClarifyForm';
import LiveText from './LiveText';
import { PhoneTop, PhoneMenu, PhoneSheet, PhoneActions, useVisibleArea } from '../../components/GlassKit/PhoneChrome';
import ReportDialog from '../../components/Chat/ReportDialog';
import './desk.css';
import '../../components/UI/glassIn.css';
import MatterPick from '../../components/AI/MatterPick';
import MatterActions from '../../components/AI/MatterActions';
import { useMenu } from '../../components/GlassKit/MenuTree';
import matterService from '../../services/matterService';
import { useBookingOpen } from '../../utils/booking';
import { callsAllowed } from '../../utils/native';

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

/** Черта в ленте: выше — сжато в память ИИ; по нажатию видно, что именно он помнит. */
function MemoryFold({ memory, lang }) {
  const { t } = useTranslation();
  return (
    <details className="ai-memory">
      <summary><span>{t('ai.memoryLine', {}, lang)}</span><span>{t('ai.memoryShow', {}, lang)}</span></summary>
      <p>{memory.text}</p>
    </details>
  );
}

const AIChatPageGlass = ({ role = 'client' }) => {
  const lawyerMode = role === 'lawyer'; // у юриста тот же ИИ, без записи к юристу и без досье клиента
  const bookingOpen = useBookingOpen();
  const noBooking = lawyerMode || !bookingOpen; // юристу запись не нужна, клиенту — пока сервер её не открыл
  const navigate = useNavigate();
  const location = useLocation();
  const autoSentRef = useRef(false);
  const { t, language, latin } = useTranslation();
  const messagesEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const historyRequestRef = useRef(0);
  const isDesktop = useMediaQuery('(min-width:1024px)');
  const isPhone = useMediaQuery('(max-width:600px)');
  // «Клиент», «User» и т. п. — заглушка вместо имени, обращаться так к человеку нельзя
  const firstName = [useSelector((s) => s.auth.user?.name || '').trim().split(/\s+/)[0]].find((n) => n && !/^(клиент|пользователь|юрист|client|user|lawyer|mijoz|мижоз|foydalanuvchi|фойдаланувчи)$/i.test(n)) || '';
  const cameraRef = useRef(null);
  const photoRef = useRef(null);
  const pageRef = useRef(null);
  const [sheet, setSheet] = useState(null); // лист снизу на телефоне: 'add', 'chat' или номер ответа
  const [reported, setReported] = useState(null); // номер ответа, на который жалуются
  const [finding, setFinding] = useState(false);
  const [offerOff, setOfferOff] = useState(null); // беседа, в которой человек отказался от предложенного шага
  const [atEnd, setAtEnd] = useState(true);
  useVisibleArea(isPhone);
  useEffect(() => {
    const page = pageRef.current;
    if (!isPhone || !page) return undefined;
    // лента знает высоту поля, поэтому последняя строка не прячется под ним, даже когда поле выросло
    const dock = page.querySelector('.ai-composer');
    const list = page.querySelector('.ai-message-region');
    const size = new ResizeObserver(() => {
      const end = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
      page.style.setProperty('--dock', `${dock.offsetHeight}px`);
      if (end && !holdRef.current) list.scrollTop = list.scrollHeight; // карточка вопросов выросла — конец ленты остаётся над ней
    });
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
  // Юрист: дело, о котором беседа. Своё поле у беседы не заводили — помним в браузере по id беседы
  const [matters, setMatters] = useState([]);
  const [pinned, setPinned] = useState(null);
  const pinKey = (id) => `ai-matter:${id}`;
  const pinOf = (id) => { try { return JSON.parse(localStorage.getItem(pinKey(id))); } catch { return null; } };
  const pin = (value) => {
    setPinned(value);
    if (!currentConversationId) return;
    if (value) localStorage.setItem(pinKey(currentConversationId), JSON.stringify(value)); else localStorage.removeItem(pinKey(currentConversationId));
  };
  useEffect(() => {
    if (!lawyerMode) return;
    matterService.list().then((list) => {
      const active = (Array.isArray(list) ? list : []).filter((m) => m.status === 'active');
      setMatters(active);
      const asked = new URLSearchParams(location.search).get('matter'); // «Спросить elex» из карточки дела
      const found = asked && active.find((m) => m.id === asked);
      if (found) setPinned({ id: found.id, title: found.title, client: found.client?.name });
    }).catch(() => setMatters([]));
  }, [lawyerMode]); // eslint-disable-line react-hooks/exhaustive-deps
  // Переписка с клиентом дела — из того же меню, что слева (данные уже в памяти)
  const menu = useMenu(lawyerMode ? 'lawyer' : null);
  const chatOf = (matterId) => menu?.clients?.find((c) => c.matters.some((x) => x.id === matterId))?.chat?.id;
  const [isLoading, setIsLoading] = useState(false);
  const [cited, setCited] = useState(null); // какая статья последнего ответа открыта справа по ярлыку
  const [panel, setPanel] = useState(null); // правая панель: 'doc' | 'laws' | 'lawyers', null — закрыта
  const [docAt, setDocAt] = useState(null); // номер ответа, чей документ на листе
  const [, redraw] = useState(0); // лист изменился — строка документа в беседе пересчитывает пустые места
  const roomy = useMediaQuery('(min-width:1280px)'); // хватает места на меню, разговор и лист сразу
  const [compacting, setCompacting] = useState(false);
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
  // «Сохранить в Досье»: беседа становится делом (или открывается уже заведённое) — там Case chain
  const saveToCase = async () => {
    const had = conversations.find((c) => c.id === currentConversationId)?.clientCase;
    if (had) { navigate(`/cases/${had.id}#board`); return; }
    if (!currentConversationId || makingCase) { navigate('/portfolio'); return; }
    const asked = messages.filter((x) => x.isUser).map((x) => x.text);
    setMakingCase(true);
    try {
      const made = await clientService.cabinet.createCase({ title: caseTitleFrom(asked[asked.length - 1] || '') || t('ai.title'), conversationId: currentConversationId, status: 'collecting_documents' });
      setConversations((list) => list.map((c) => (c.id === currentConversationId ? { ...c, clientCase: { id: made.id, title: made.title } } : c)));
      toast.success(t('path.made'));
      navigate(`/cases/${made.id}#board`);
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
  const uiLang = language === 'uz' && latin ? 'uzl' : language;
  // язык хода: сервер решает его по сообщению человека и хранит с ответом (blocks.lang); у старых ответов — по их тексту.
  // Всё у ответа — ход работы, законы, вопросы, кнопки и подсказки — идёт на нём, а не на языке интерфейса
  // Память беседы: сервер сжимает разговор по кнопке; ИИ дальше видит память и последние реплики, переписка остаётся целиком
  const memory = conversations.find((c) => c.id === currentConversationId)?.memory || null;
  const memoryAt = memory ? messages.findIndex((m) => new Date(m.createdAt || m.timestamp).getTime() > new Date(memory.upTo).getTime()) : -1;
  const since = (memory ? (memoryAt < 0 ? [] : messages.slice(memoryAt)) : messages).filter((m) => !m.isError).length;
  // столько реплик читает elex (chatMemory.WINDOW и KEEP на сервере): дальше начало разговора выпадает — предлагаем сжать
  // вопросы elɘx перед документом: карточка в той же стеклянной форме, что и поле ввода, над ним
  const asking = !isLoading && lastMessage && !lastMessage.isUser && lastMessage.blocks?.clarify?.questions?.length ? lastMessage.blocks.clarify : null;
  const crowded = Boolean(currentConversationId) && !isLoading && since >= (memory ? 6 : 8);
  const compactChat = async () => {
    const id = currentConversationId;
    setCompacting(true);
    try {
      const done = await clientService.aiChat.compact(id, uiLang);
      setConversations((list) => list.map((c) => (c.id === id ? { ...c, memory: done.memory } : c)));
      toast.success(t('ai.memoryDone', {}, langAt(messages.length - 1)));
    } catch {
      toast.error(t('ai.memoryFail', {}, langAt(messages.length - 1)));
    } finally {
      setCompacting(false);
    }
  };
  const langAt = (i) => {
    const m = messages[i];
    const answer = m && !m.isUser ? m : messages[i + 1];
    if (answer?.blocks?.lang) return answer.blocks.lang;
    if (answer && !answer.isError && answer.text) return langOf(answer.text);
    return stage?.lang || [...messages.slice(0, i)].reverse().find((x) => x.blocks?.lang)?.blocks.lang || uiLang;
  };
  // язык разговора сейчас: подписи вокруг поля говорят на нём, а не на языке интерфейса
  const talkLang = messages.length ? langAt(isLoading ? messages.length : messages.length - 1) : uiLang;
  const tk = (key, params) => t(key, params, talkLang); // подписи у поля ввода — на языке разговора
  const turn = isLoading || lastMessage?.fresh ? messages.map((m) => m.isUser).lastIndexOf(true) : -1;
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
    let on = true;
    const requestId = historyRequestRef.current;
    const alive = () => on && requestId === historyRequestRef.current; // пока грузилось, человек мог открыть другую беседу
    (async () => {
      try {
        setLoadError(null);
        const data = await clientService.aiChat.getConversations();
        if (!on) return;
        const list = Array.isArray(data) ? data : [];
        setConversations(list);
        if (!alive()) return;
        // Из дела приходим в его диалог; вопрос с другой страницы всегда начинает новый
        const { conversationId, autoSend, fresh } = location.state || {};
        const byMatter = lawyerMode && new URLSearchParams(location.search).get('matter'); // «Спросить elex» из дела — новая беседа по нему
        const openId = conversationId || (!autoSend && !fresh && !byMatter && list[0]?.id);
        if (openId) {
          setIsLoadingHistory(true);
          setCurrentConversationId(openId);
          if (lawyerMode) setPinned(pinOf(openId));
          const history = await clientService.aiChat.getChatHistory(openId);
          if (!alive()) return;
          const messagesList = Array.isArray(history) ? history : [];
          setMessages((sent) => [...messagesList, ...sent]); // вопрос, отправленный раньше истории, остаётся
          const lastAi = [...messagesList].reverse().find((m) => !m.isUser && m.category);
          if (lastAi?.category) setCurrentCategory(lastAi.category);
          setIsLoadingHistory(false);
        }
      } catch (error) {
        if (on) { console.error('Error loading conversations:', error); setLoadError(error); }
      } finally {
        if (alive()) setIsLoadingHistory(false);
      }
    })();
    return () => { on = false; };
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
    if (lawyerMode) setPinned(pinOf(conversationId));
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
    setPinned(null);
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
  // picked — текст нажатой кнопки (вариант, подсказка): язык разговора он не меняет
  const handleSendMessage = async (overrideText, { picked = false, files = attachedFiles } = {}) => {
    const baseText = typeof overrideText === 'string' ? overrideText : inputMessage;
    if ((!baseText.trim() && files.length === 0) || isLoading) return;
    // беседа началась: обновление страницы вернёт к ней, а не к чистому чату
    if (location.state?.fresh) window.history.replaceState({ ...window.history.state, usr: null }, '');

    const fileNames = files.map((f) => f.name);
    const msgText = baseText.trim() + (fileNames.length > 0 ? `\n\n📎 ${t('ai.attached')}: ${fileNames.join(', ')}` : '');

    const userMessage = {
      text: msgText,
      isUser: true,
      timestamp: new Date().toISOString(),
      files: fileNames,
      sent: true, // ушло сейчас, а не поднято из истории: только оно и движется
      attached: files, // «Повторить» отправляет их снова
    };

    // тот же вопрос после сбоя (кнопкой или из поля) встаёт на место неудачной пары: сервер её не хранит
    setMessages((prev) => {
      const [asked, failed] = prev.slice(-2);
      return [...(failed?.isError && asked.isUser && asked.text.split('\n\n📎')[0] === baseText.trim() ? prev.slice(0, -2) : prev), userMessage];
    });
    const sentMessage = baseText;
    const filesToSend = [...files];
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
      const response = await clientService.aiChat.sendMessage(sentMessage, currentConversationId, filesToSend, onStage, stopRef.current.signal, lawyerMode ? pinned?.id : undefined, { picked, ui: uiLang });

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
        remembered: response.remembered,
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
        if (response.matter) localStorage.setItem(pinKey(response.conversationId), JSON.stringify(pinned));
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
        if (error?.response?.status === 400) draft(sentMessage); // файл не прочитан: вопрос заново не набирать, только приложить другой снимок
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
    : { display: 'flex', flexDirection: 'column', height: '100%', maxWidth: 'var(--ai-col)', margin: '0 auto' };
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
  const liveDoc = isLoading && stage?.doc ? { ...stage.doc, label: (talkLang === 'ru' && stage.doc.label) || tk('ai.tabDoc') } : null; // документ пишется: лист открыт с первых секунд; elex называет его по-русски
  // верблюжонок сидит у последнего вопроса, а не внутри хода работы: ход исчезает с готовым ответом, а он ещё уходит
  const lastAsked = lawyerMode || isLoadingHistory || messages[messages.length - 1]?.isError ? -1 : messages.map((m) => Boolean(m.isUser)).lastIndexOf(true);
  const tabs = [(docMessage || liveDoc) && ['doc', tk('ai.tabDoc')], lawsShown.length > 0 && ['laws', tk('ai.lawsCount', { n: lawsShown.length })], !lawyerMode && ['lawyers', tk('ai.tabLawyers')]].filter(Boolean);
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
        {tab === 'doc' && liveDoc && <DocLive label={liveDoc.label} draft={stage.draft} />}
        {tab === 'doc' && !liveDoc && <DocPaper key={docKey(docAt)} doc={docMessage.blocks.document} text={docMessage.text} storeKey={docKey(docAt)} caseId={dossierOf()?.id} onChange={() => redraw((n) => n + 1)} />}
        {tab === 'laws' && <Found explain={lawsLive ? undefined : clientService.aiChat.explainLaw} key={lawsLive ? 'live' : `${messages.length}:${cited?.n}`} sources={lawsShown} lang={lawsLive ? langAt(messages.length) : langAt(messages.length - 1)} openAt={!lawsLive && cited?.of === messages.length ? cited.at : 0} />}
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
            {tk(lawyerMode ? 'ai.serviceUnavailableLawyer' : 'ai.serviceUnavailable')}
          </div>
        )}
        {!online && <div role="status" style={{ padding: '12px 14px', borderRadius: 10, background: 'rgba(176,112,112,0.10)', color: 'var(--error)', fontSize: 13 }}>{tk('ai.offline')}</div>}
        {isPhone && <PendingPromo />}
        {isEmpty && isPhone && (
          <div className="aip-hello">
            <div><h1>{firstName ? t('ai.helloName', { name: firstName }) : t('ai.hello')}</h1><p>{t(lawyerMode ? 'ai.welcomeSubLawyer' : 'ai.welcomeSub')}</p><p className="ai-elex-note">{t('ai.elexNote')}</p></div>
            <ul>{t(lawyerMode ? 'ai.examplesLawyer' : 'ai.examples').map((q) => <li key={q}><button type="button" onClick={() => draft(q)}>{q}</button></li>)}</ul>
          </div>
        )}
        {isEmpty && !isPhone && (
          <div style={{ textAlign: 'center', marginBottom: 6, marginTop: 'auto' }}>
            <h1 className="ai-hello">{firstName ? t('ai.helloName', { name: firstName }) : t('ai.hello')}</h1>
            <div style={{ fontSize: 14, color: 'var(--text2)', lineHeight: 1.5 }}>
              {t(lawyerMode ? 'ai.welcomeSubLawyer' : 'ai.welcomeSub')}
            </div>
            <div className="ai-elex-note">{t('ai.elexNote')}</div>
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
        {messages.map((m, index) => <React.Fragment key={`m${index}`}>{memory && index === memoryAt && <MemoryFold memory={memory} lang={langAt(index - 1)} />}{((m, index) => {
          const tl = (key, params) => t(key, params, langAt(index)); // подписи у ответа — на языке хода
          const sources = Array.isArray(m.sources) ? m.sources : [];
          // вопросы перед документом: карточка живёт, пока на неё не ответили; ответ в ленте — одна свёрнутая строка
          const qs = (x) => (!x || x.isUser ? null : x.blocks?.clarify?.questions?.length ? x.blocks.clarify : null);
          const intro = qs(m) ? introOf(m.text, qs(m)) : '';
          if (qs(m) && !intro && index < messages.length - 1) return null;
          if (m.isUser && qs(messages[index - 1]) && m.text !== qs(messages[index - 1]).skip) {
            return (
              <details key={index} data-msg={index} className="ai-answered" style={{ opacity: found(m) ? 1 : 0.3 }}>
                <summary>{tl('ai.youAnswered')}: {answersOf(m.text).join(' · ')}</summary>
                <p>{m.text}</p>
              </details>
            );
          }
          return (
          m.isUser ? (
            <div key={index} data-msg={index} style={{ alignSelf: 'flex-end', maxWidth: '70%', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 7, opacity: found(m) ? 1 : 0.3 }}>
              {m.files && m.files.length > 0 && m.files.map((fn, fi) => (
                <div key={fi} className={m.sent ? 'glass-in' : undefined} style={{
                  '--i': fi, display: 'flex', alignItems: 'center', gap: 9,
                  background: 'color-mix(in srgb, var(--accent) 82%, #FFFFFF)', color: '#FFFFFF',
                  borderRadius: 12, padding: '9px 13px 9px 10px',
                }}>
                  <span style={{ width: 28, height: 28, flexShrink: 0, borderRadius: 6, background: 'rgba(255,255,255,0.22)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <DescriptionOutlined sx={{ fontSize: 16 }} />
                  </span>
                  <div style={{ fontSize: 12.5, fontWeight: 500 }}>{fn}</div>
                </div>
              ))}
              <div {...(isPhone && { role: 'button', tabIndex: 0, 'aria-haspopup': 'dialog', onClick: () => setSheet(index), onKeyDown: (e) => { if (e.key === 'Enter') setSheet(index); } })} className={m.sent ? 'glass-in' : undefined} style={{ '--i': m.files?.length || 0, background: 'var(--accent)', color: 'var(--on-accent)', padding: '13px 17px', borderRadius: '12px 12px 4px 12px', fontSize: 14, lineHeight: 1.55, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {m.files?.length ? m.text.split('\n\n📎 ')[0] : m.text.replace('\n\n📎 ', '\n\n')}
              </div>
            </div>
          ) : (
            <div key={index} data-msg={index} className={qs(m) ? 'ai-msg ai-asking' : 'ai-msg'} style={{ alignSelf: 'flex-start', width: '100%', maxWidth: 'var(--ai-col)', display: 'flex', gap: 10, opacity: found(m) ? 1 : 0.3 }}>
              <span className="ai-av" aria-hidden="true" style={{ flexShrink: 0, marginTop: 14 }}><Logo markOnly height={22} /><SheetMark /></span>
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
                        onClick={() => handleSendMessage(messages[index - 1].text.split('\n\n📎')[0], { files: messages[index - 1].attached || [] })}
                      >{tl('common.retry')}</button>
                    )}
                  </div>
                ) : (
                  <div className={`ai-answer${m.fresh && !m.drafted ? ' ai-fresh' : ''}${m.drafted ? ' ai-settled' : ''}`} style={{ fontSize: 16, lineHeight: 1.6, color: 'var(--text)', wordBreak: 'break-word' }}>
                    {/* у свежего ответа ход работы свой, у ответа из истории — сохранённый сервером */}
                    {(m.trace || m.blocks?.trace) && <Trace trace={m.trace || m.blocks.trace} lang={langAt(index)} />}
                    {(() => {
                      const shaped = shapeAnswer(m.text, sources);
                      const props = { text: accent(radarWords(shaped, tl('ai.radar'))), cites: sources.filter((x) => !x.missing).map((x) => lawNumber(x.ref)).filter(Boolean), onCite: (n) => citeTo(n, index) };
                      // текст сообщения повторяет те же вопросы — показываем только карточку
                      // последний вопрос elɘx — ответы внизу у поля ввода, в ленте только короткая строка
                      // сами вопросы стоят в карточке у поля — в ленте только вводный текст перед ними
                      if (qs(m)) return intro ? <MarkdownMessage {...props} text={intro} /> : null;
                      return m.live
                        ? <LiveText {...props} follow={!isPhone} onDone={() => setMessages((list) => list.map((x) => (x === m ? { ...x, live: false } : x)))} />
                        : (() => {
                          // лист с ячейками — когда у ответа есть вывод; иначе (старые и нестандартные ответы) обычный текст
                          const blocks = blocksOf(shaped, m.blocks);
                          if (!blocks.verdict) return <MarkdownMessage {...props} />;
                          // пока в документе есть пустые места, это черновик, а не «готово»
                          if (blocks.document && leftIn(m.text, docKey(index)) > 0) blocks.verdict = blocks.verdict.replace(/^(Готово|Тайёр|Tayyor|Done|Ready)(?=[\s:.,!])/i, tl('ai.draftWord'));
                          if (blocks.why) blocks.why = radarWords(blocks.why, tl('ai.radar'));
                          const last = index === messages.length - 1;
                          return <AnswerSheet blocks={blocks}
                            paper={blocks.document && <>
                              <DocRow doc={blocks.document} text={m.text} left={leftIn(m.text, docKey(index))} open={tab === 'doc' && docAt === index} onOpen={() => openDoc(index)} />
                              {docSheet(m.text).notes && <div className="ai-sheet-notes"><MarkdownMessage text={docSheet(m.text).notes} cites={[]} /></div>}
                            </>}
                            md={{ cites: props.cites, onCite: props.onCite }} lang={langAt(index)} onOption={last && !isLoading ? (o) => handleSendMessage(o, { picked: true }) : undefined} onBook={noBooking ? undefined : (spec) => (spec || m.category ? handleBookByTopic(spec || m.category) : navigate('/lawyers'))}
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
                        <GavelOutlined sx={{ fontSize: 16, color: 'var(--accent-dark)' }} /> {tl('cases.lawsNear')}
                      </div>
                      <LawSources sources={sources} lang={langAt(index)} explain={clientService.aiChat.explainLaw} />
                    </div>
                  ) : isDesktop && index === messages.length - 1 && !sources.some((x) => x.active === false) ? null : (
                    <details className="ai-fold" style={{ marginTop: 14 }} open={sources.some((x) => x.active === false)}>
                      <summary>
                        <span>
                          {tl('ai.lawsCount', { n: sources.length }, langOf(m.text))}
                          {sources.some((x) => x.active === false) && <b style={{ color: 'var(--error)', fontWeight: 600 }}> · {tl('cases.lawInactive')}</b>}
                        </span>
                      </summary>
                      <LawSources sources={sources} lang={langAt(index)} explain={clientService.aiChat.explainLaw} />
                    </details>
                  )
                )}

                {/* Карточка «Важно» — предупреждение, что AI-ответ не заменяет юриста. */}
                {!m.live && m.savedFiles > 0 && <p style={{ margin: '12px 0 0', fontSize: 12.5, color: 'var(--text2)' }}>{tl('ai.filesSaved', { n: m.savedFiles }, langOf(m.text))}</p>}
                {!m.isError && !m.live && m.category && <p style={{ margin: '12px 0 0', fontSize: 12.5, lineHeight: 1.5, color: 'var(--text3)' }}>{tl('ai.cautionText')}</p>}
                {/* ИИ просит уточнить — поля для ответа стоят прямо под его вопросом */}
                {index === messages.length - 1 && !isLoading && !m.live && askPoints(m.text).length > 0 && <ClarifyForm key={index} points={askPoints(m.text)} onSend={(text) => handleSendMessage(text, { picked: true })} />}
                {/* готовый следующий шаг от ИИ: нажатие отправляет его обычным сообщением в ту же беседу */}
                {index === messages.length - 1 && !isLoading && !m.live && lastBlocks?.next && (
                  <button type="button" className="ai-next" onClick={() => handleSendMessage(lastBlocks.next, { picked: true })}><span>{lastBlocks.next}</span><ArrowForwardRounded sx={{ fontSize: 18 }} /></button>
                )}
                {/* предложение следующего шага: согласие и отказ одной заметности; отказ держим до конца беседы и в ИИ не шлём */}
                {index === messages.length - 1 && !isLoading && !m.live && lastBlocks?.offer && offerOff !== (currentConversationId || 'new') && !(noBooking && lastBlocks.offer.kind === 'lawyer') && (
                  <div className="ai-offer">
                    {lastBlocks.offer.known && <p>{lastBlocks.offer.known}</p>}
                    <button type="button" className="ai-next" onClick={() => {
                      const { kind, label } = lastBlocks.offer;
                      if (kind === 'lawyer') return m.category ? handleBookByTopic(m.category) : navigate('/lawyers');
                      if (kind === 'deadline') return navigate(calcLink({ date: lastBlocks.offer.date }, lawyerMode ? '/lawyer/calc' : '/calc')); // срок ставится в напоминания дела из калькулятора
                      return handleSendMessage(label, { picked: true });
                    }}><span>{lastBlocks.offer.label}</span><ArrowForwardRounded sx={{ fontSize: 18 }} /></button>
                    <button type="button" className="ai-next" onClick={() => setOfferOff(currentConversationId || 'new')}><span>{lastBlocks.offer.decline || tl('ai.offerDecline')}</span></button>
                    {lastBlocks.offer.kind === 'deadline' && <small>{tl('ai.offerDeadlineNote')}</small>}
                  </div>
                )}
                {/* юрист, беседа о деле: ответ — листом на доску дела или черновиком клиенту */}
                {lawyerMode && pinned && !m.isError && !m.live && !(index === messages.length - 1 && isLoading) && (
                  <MatterActions matter={pinned} question={messages[index - 1]?.isUser ? messages[index - 1].text : ''} answer={m.text} chatId={chatOf(pinned.id)} />
                )}
                {!m.isError && !m.live && (
                  <div className="ai-actions" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 20px', marginTop: 14, paddingTop: 10, borderTop: '1px solid var(--border)' }}>
                    {m.category && !noBooking && !m.blocks?.lawyer && ( // причину и кнопку уже показал лист ответа
                      <button
                        onClick={() => handleBookByTopic(m.category)}
                        disabled={bookingLoadingCat !== null}
                        // главное действие на листе одно: если ИИ предложил готовый шаг, запись к юристу стоит тихой ссылкой
                        className={m.blocks?.action || m.blocks?.next ? 'ai-pill' : 'console-btn primary'} style={m.blocks?.action || m.blocks?.next ? undefined : { minHeight: 40 }}
                      >
                        {bookingLoadingCat === m.category ? tl('ai.searching') : tl('ai.bookByTopic')}
                      </button>
                    )}
                    {decisionHint(messages[index - 1]?.isUser ? messages[index - 1].text : '') && (
                      <button
                        onClick={() => navigate(calcLink(decisionHint(messages[index - 1].text)))}
                        className="ai-pill"
                      >
                        {tl('calc.fromCase')}
                      </button>
                    )}
                    {index === messages.length - 1 && wantsFiles(m.text) && (
                      <button className="ai-pill" onClick={() => fileInputRef.current?.click()}>{tl('ai.attachAsked')}</button>
                    )}
                    {!isPhone && index === messages.length - 1 && messages[index - 1]?.isUser && (
                      <button className="ai-pill" onClick={() => draft(messages[index - 1].text.split('\n\n📎')[0])}>{tl('ai.askAgain')}</button>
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
                      {copiedMessageIndex === index ? tl('ai.copied') : tl('ai.copy')}
                    </button>
                    {!lawyerMode && <button type="button" disabled={makingCase} onClick={saveToCase} className="ai-act">{tl('ai.saveToPortfolio')}</button>}
                    <details className="ai-more">
                      <summary className="ai-act">{tl('ai.more')}</summary>
                      <div>
                        <button onClick={() => printOne(index)} className="ai-act">{tl('ai.printOne')}</button>
                        {currentConversationId && <button type="button" className="ai-act" aria-pressed={Boolean(m.pinned)} onClick={() => rate(m, !m.pinned, 'pinned')}>{t(m.pinned ? 'ai.pinned' : 'ai.pin')}</button>}
                        <button type="button" className="ai-act" onClick={() => setReported(index)}>{t('report.answer')}</button>
                      </div>
                    </details>
                    {currentConversationId && (
                      <span className="ai-rate">
                        <span>{tl('ai.helpedAsk')}</span>
                        <button type="button" aria-pressed={m.helpful === true} onClick={() => rate(m, true)}>{tl('ai.yes')}</button>
                        <button
                          type="button"
                          aria-pressed={m.helpful === false}
                          // не помогло — сразу возвращаем вопрос в поле, чтобы спросить иначе
                          onClick={() => { rate(m, false); if (index === messages.length - 1 && messages[index - 1]?.isUser) draft(messages[index - 1].text.split('\n\n📎')[0]); }}
                        >{tl('ai.no')}</button>
                      </span>
                    )}
                    </>}
                  </div>
                )}
                {/* что обычно спрашивают следом: одно нажатие вместо набора на телефоне */}
                {isPhone && !m.isError && !m.live && !isLoading && index === messages.length - 1 && !asks && !asking && !lastBlocks?.document && !lastBlocks?.next && !lastBlocks?.offer && (
                  <div className="aip-next">{tl('ai.followUps').filter((q) => !messages.some((x) => x.isUser && x.text === q)).map((q) => <button key={q} type="button" onClick={() => handleSendMessage(q, { picked: true })}>{q}<ArrowUpwardRounded sx={{ fontSize: 18 }} /></button>)}</div>
                )}
                {m.helpful === false && !lawyerMode && ( // кнопка записи по теме уже стоит выше, когда тема известна
                  <p className="ai-alldone" role="status">
                    <span>{tl('ai.notHelpedOffer')}</span>
                    {!m.category && !m.blocks?.lawyer && <button type="button" className="ai-pill" onClick={() => navigate('/lawyers')}>{tl('nav.findLawyer')}</button>}
                  </p>
                )}
                {!m.isError && !m.live && !lawyerMode && index === messages.length - 1 && currentConversationId && (() => {
                  const dossier = conversations.find((c) => c.id === currentConversationId)?.clientCase;
                  const asked = messages.filter((x) => x.isUser).map((x) => x.text);
                  if (!dossier && !looksLikeDispute(asked)) return null;
                  const title = caseTitle ?? caseTitleFrom(asked[asked.length - 1]); // название — из вопроса, на который ответили
                  return (
                    <div className="ai-guide">
                      <PathLine step={dossier ? 1 : 0} lang={langAt(index)} />
                      {dossier ? <>
                        <p>{tl('path.dossierOn', { title: dossier.title })}</p>
                        <button type="button" className="console-btn primary" onClick={() => navigate(`/cases/${dossier.id}`)}>{tl('path.openDossier')}</button>
                        {!noBooking && <button type="button" className="thread-action" style={{ marginLeft: 20 }} onClick={() => (m.category ? handleBookByTopic(m.category) : navigate('/lawyers'))}>{tl('path.hour')}</button>}
                      </> : (
                        <form onSubmit={(e) => makeDossier(e, title)}>
                          <p>{tl('path.offer')}</p>
                          <div className="thread-ask" style={{ marginTop: 10 }}>
                            <input aria-label={tl('path.caseName')} value={title} maxLength={200} onChange={(e) => setCaseTitle(e.target.value)} placeholder={tl('path.caseName')} />
                            <button type="submit" className="console-btn primary" disabled={makingCase || !title.trim()} style={{ minHeight: 40 }}>{tl('path.make')}</button>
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
        })(m, index)}{m.remembered?.length > 0 && <Remembered items={m.remembered} />}{index === lastAsked && <CamelSeat show={isLoading && !stage?.draft && !liveDoc} keep={isLoading} />}</React.Fragment>)}
        {memory && memoryAt < 0 && <MemoryFold memory={memory} lang={langAt(messages.length - 1)} />}

        {/* индикатор один и тот же (счётчик времени не сбрасывается): до черновика — список этапов, с черновиком — строка над ним */}
        {!isLoading && !messages[messages.length - 1]?.isUser && !messages[messages.length - 1]?.isError && messages.length > 0 && <MemoryOffer />}
        {isLoading && <Thinking lang={langAt(messages.length)} compact={isPhone || Boolean(stage?.draft) || Boolean(liveDoc)} writing={Boolean(stage?.draft)} stage={stage?.stage} found={stage?.found} sources={lawsLive ? undefined : stage?.sources} log={stage?.log} understood={stage?.understood} onWrong={() => stopRef.current?.abort()} files={messages[messages.length - 1]?.files?.length > 0} />}

        {/* короткий режим: черновик растёт тем же листом — вывод первым, риски и шаги следом; до сверки он помечен */}
        {liveDoc && (
          <div className="ai-msg" style={{ alignSelf: 'flex-start', width: '100%', maxWidth: 'var(--ai-col)', paddingLeft: 32 }}>
            <p className="ai-doc-say">{t(liveDoc.edit ? 'ai.docFix' : 'ai.docSay', { name: liveDoc.label.toLowerCase() }, langAt(messages.length))}</p>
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
            <div className="ai-msg ai-draft" aria-live="off" style={{ alignSelf: 'flex-start', width: '100%', maxWidth: 'var(--ai-col)', display: 'flex', gap: 10 }}>
              <span className="ai-av" aria-hidden="true" style={{ flexShrink: 0, marginTop: 14 }}><Logo markOnly height={22} /><SheetMark /></span>
              <div style={{ flex: 1, minWidth: 0, padding: '12px 0 0' }}>
                <div className="ai-answer" style={{ fontSize: 16, lineHeight: 1.6, color: 'var(--text)', wordBreak: 'break-word' }}>
                  {blocks.verdict ? <AnswerSheet blocks={blocks} md={{ cites: [] }} lang={langAt(messages.length)} /> : <MarkdownMessage text={shaped} cites={[]} />}
                  {isPhone && <span className="ai-caret" aria-hidden="true" />}<p className="ai-draft-note">{t('ai.draftNote', {}, langAt(messages.length))}</p>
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
        <AiConsentOff />
        {!isPhone && unseen && !atEnd && <button type="button" className="ai-ready" onClick={scrollToBottom}><span role="status">{t('ai.answerReady', {}, talkLang)}</span><ArrowDownwardRounded sx={{ fontSize: 18 }} /></button>}
        {isPhone && <>
          <input ref={cameraRef} type="file" accept="image/jpeg,image/png" capture="environment" style={{ display: 'none' }} onChange={handleFileSelect} />
          <input ref={photoRef} type="file" multiple accept="image/jpeg,image/png" style={{ display: 'none' }} onChange={handleFileSelect} />
          {!atEnd && !asking && messages.length > 0 && <button type="button" className={unseen ? 'aip-end wide' : 'aip-end'} aria-label={unseen ? undefined : tk('ai.toEnd')} onClick={() => { holdRef.current = false; scrollToBottom(); }}>
            {unseen && <span role="status">{t(asks ? 'ai.hasQuestion' : 'ai.answerReady', {}, talkLang)}</span>}<ArrowDownwardRounded sx={{ fontSize: 20 }} />
          </button>}
        </>}

        {dropping && <p className="ai-drop" role="status">{tk('ai.dropHere')}</p>}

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
              {voiceText || `${tk('ai.listening')}…`}
            </div>
            <button
              onClick={stopVoice}
              style={{ background: 'var(--accent)', border: 'none', color: 'var(--on-accent)', fontSize: 13, fontWeight: 500, letterSpacing: 0, padding: '11px 26px', borderRadius: 22, cursor: 'pointer', fontFamily: 'inherit' }}
            >
              {tk('ai.stop')}
            </button>
          </div>
        )}

        {lawyerMode && <MatterPick matters={matters} pinned={pinned} onPin={pin} open={isEmpty} disabled={isLoading} />}
        {/* Input row: вопросы elɘx и предложение сжать — в одной форме с полем, сверху; поле не ложится на них */}
        {isEmpty && !lawyerMode && !isLoading && !historyError && <Camel pose="sit" />}
        <div className={asking ? 'ai-joint asking' : crowded ? 'ai-joint crowded' : 'ai-joint'}>
        {asking && <AskDock key={`${currentConversationId}-${messages.length}`} clarify={asking} lang={langAt(messages.length - 1)} onSend={(text) => handleSendMessage(text, { picked: true })} />}
        {!asking && crowded && (
          <div className="ai-crowded" role="status">
            <p>{t('ai.memoryOffer', {}, langAt(messages.length - 1))}</p>
            <button type="button" className="console-btn" disabled={compacting} onClick={compactChat}>{t(compacting ? 'ai.memoryBusy' : 'ai.memoryButton', {}, langAt(messages.length - 1))}</button>
          </div>
        )}
        <div className={isPhone && !isEmpty && !armed && !voiceOn ? 'ai-field slim' : 'ai-field'} style={{ display: 'flex', alignItems: 'flex-end', gap: 8, background: 'var(--canvas)', border: '1px solid var(--border-strong)', borderRadius: 'var(--radius)', padding: '5px 6px 5px 8px' }}>
          {/* Приложенные файлы лежат в самом поле, над текстом: расширение, имя, размер, убрать */}
          {attachedFiles.length > 0 && (
            <ul className="ai-files">
              {attachedFiles.map((file, i) => (
                <li key={`${file.name}-${i}`} className="glass-in">
                  <b>{(file.name.split('.').pop() || '').toUpperCase().slice(0, 4)}</b>
                  <span title={file.name}>{file.name}</span>
                  <small>{formatSize(file.size)}</small>
                  <button type="button" aria-label={`${tk('ai.removeFile')}: ${file.name}`} onClick={() => removeFile(i)}><CloseOutlined sx={{ fontSize: 15 }} /></button>
                </li>
              ))}
            </ul>
          )}
          <button
            onClick={() => (isPhone ? setSheet('add') : fileInputRef.current?.click())}
            aria-label={tk(isPhone ? 'ai.addTitle' : 'ai.attachFile')}
            disabled={capabilities?.ai === false}
            title={tk('ai.attachFile')}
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
            placeholder={t(isPhone && !isEmpty ? (isLoading ? 'ai.nextQuestion' : 'ai.writeQuestion') : isLoading ? 'ai.placeholderBusy' : 'ai.placeholder', {}, talkLang)}
            rows={1}
            disabled={capabilities?.ai === false || !online}
            style={{ flex: 1, border: 'none', outline: 'none', resize: 'none', fontFamily: 'inherit', fontSize: 15, color: 'var(--text)', padding: '7px 0', lineHeight: 1.45, maxHeight: 146 }}
          />
          {callsAllowed() && <button
            className="mic-btn"
            onClick={toggleVoice}
            aria-label={tk('ai.voiceInput')}
            disabled={capabilities?.ai === false}
            title={tk('ai.voiceInput')}
            style={{
              background: voiceOn ? 'var(--accent)' : 'transparent', border: 'none', width: 36, height: 36, borderRadius: 'var(--radius)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', color: voiceOn ? 'var(--on-accent)' : 'var(--text3)', cursor: 'pointer',
            }}
          >
            <MicNoneOutlined sx={{ fontSize: 20 }} />
          </button>} {/* микрофона в приложении 1.0 нет: голосовой ввод вернётся вместе со звонками */}
          <button
            onClick={isLoading ? () => stopRef.current?.abort() : handleSendMessage}
            aria-label={tk(isLoading ? 'ai.stop' : 'ai.send')}
            title={tk(isLoading ? 'ai.stop' : 'ai.send')}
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
        </div>
        {/* Честно о хранении: что остаётся у нас и как это стереть */}
        {/* одна тихая строка; обещание о данных не убрано — раскрывается по нажатию */}
        {!isPhone && <div className="ai-hint">
          <span>{tk('ai.keysHint')} ·</span>
          <details className="ai-store"><summary>{tk('ai.storeHow')}</summary>{tk('ai.storeNote')}</details>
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
      <PhoneSheet open={sheet === 'add'} onClose={() => setSheet(null)} label={tk('ai.addTitle')}
        tiles={[
          { icon: 'camera', label: tk('ai.addCamera'), onClick: () => cameraRef.current?.click() },
          { icon: 'image', label: tk('ai.addPhoto'), onClick: () => photoRef.current?.click() },
          { icon: 'document', label: tk('ai.addFile'), onClick: () => fileInputRef.current?.click() },
        ]}
        rows={[
          { icon: 'edit', label: tk('ai.askDocument'), onClick: () => draft(tk('ai.askDocumentDraft')) },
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
          !lawyerMode && { icon: 'save', label: t('ai.saveToPortfolio'), onClick: saveToCase },
          { icon: 'print', label: t('ai.printOne'), onClick: () => setTimeout(() => printOne(sheet), 300) },
          { icon: 'warning', label: t('report.answer'), onClick: () => setReported(sheet) },
        ] : []} />
    </>
  );

  return (
    <GlassShell active={lawyerMode ? '/lawyer/ai' : '/ai-chat'} focus={wide || Boolean(isDesktop && !roomy && tab)} side={isPhone ? undefined : conversationsPanel} bare={isPhone} title={t(lawyerMode ? 'nav.aiChat' : 'ai.title')} subtitle={t(lawyerMode ? 'ai.subtitleLawyer' : 'ai.subtitle')} role={role}>
      <div ref={pageRef} className={`ai-page${isPhone ? ' aip' : ''}${isDesktop ? ' ai-desk' : ''}${isDesktop && tab ? (tab === 'doc' ? ' with-doc' : ' with-notes') : ''}`} style={containerStyle}>
        {chatPanel}
        {isDesktop ? sidePanel : <Drawer anchor="right" open={Boolean(tab)} onClose={() => setPanel(null)} PaperProps={{ className: 'ai-drawer' }}>{sidePanel}</Drawer>}
      </div>
      {isPhone && phoneLayer}
      <ReportDialog open={reported !== null} onClose={() => setReported(null)} subject="Жалоба на ответ elex"
        context={reported === null ? '' : `Беседа ${currentConversationId || '—'}\nВопрос: ${(messages[reported - 1]?.isUser && messages[reported - 1].text) || '—'}\n\nОтвет elex:\n${messages[reported]?.text || ''}`} />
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
      <ChatStyles />
    </GlassShell>
  );
};

export default AIChatPageGlass;
