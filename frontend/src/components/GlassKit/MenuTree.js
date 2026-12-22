import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useQuery, useQueryClient } from 'react-query';
import Icon from '../UI/Icon';
import matterService from '../../services/matterService';
import clientService from '../../services/clientService';
import { stripMarkdown } from '../../pages/AI/aiFormat';
import SwipeRow from '../UI/SwipeRow';
import { useNews } from '../../utils/news';
import { notGone, removeChat } from '../../utils/goneChats';
import { nearDate } from '../../utils/nearDate';
import { useTranslation } from '../../i18n';
import './menuTree.css';

/**
 * Меню-папки: у клиента — его дела, у юриста — его клиенты. Открыта одна папка, внутри на нити лежит всё, что к ней относится.
 * Строки появляются, только когда за ними что-то есть: нет юриста — нет «Переписки».
 */

const dayOf = (date, language) => new Date(date).toLocaleDateString({ en: 'en', uz: 'uz' }[language] || 'ru', { day: 'numeric', month: 'short' });
const near = (date) => new Date(date) - Date.now() < 7 * 864e5;
const hours = (minutes) => Math.round(minutes / 6) / 10;

const meetingRow = (meeting, to, t, language) => meeting && {
  key: 'meeting', to, label: t('menu.meeting'), hot: meeting.status === 'payment_pending' || meeting.status === 'in_progress',
  note: ['payment_pending', 'pending', 'in_progress'].includes(meeting.status) ? t(`menu.meeting_${meeting.status}`) : meeting.startAt ? nearDate(meeting.startAt, language).toLowerCase() : '',
};
const chatRow = (chat, label, t) => chat && { key: 'chat', to: `/consultations/chat/${chat.id}`, label, note: chat.unread ? t('menu.fresh', { n: chat.unread }) : '', hot: chat.unread > 0 };

export const caseRows = (c, t, language) => {
  const page = `/cases/${c.id}`;
  const led = c.work?.status === 'active';
  return [
    c.work?.status === 'offered' && { key: 'offer', to: page, label: t('menu.offer'), note: t('menu.needAnswer'), hot: true },
    { key: 'board', to: `${page}/board`, label: t('menu.board'), note: c.sheets ? t('menu.sheets', { n: c.sheets }) : '', sheets: c.sheets || 0 },
    chatRow(c.chat, t('menu.lawyerChat'), t),
    meetingRow(c.meeting, `/consultations/${c.meeting?.id}`, t, language),
    { key: 'documents', to: `${page}#documents`, label: t('menu.documents'), note: c.documents || '' },
    c.deadline && { key: 'deadline', to: `${page}#deadlines`, label: c.deadline.title, note: t('menu.until', { date: dayOf(c.deadline.dueAt, language) }), hot: near(c.deadline.dueAt) },
    led && { key: 'pay', to: c.work.owed ? `/invoices/${c.work.owed.id}` : `${page}#hours`, label: t('menu.pay'), note: c.work.owed ? t('menu.invoice') : t('menu.hoursOf', { n: hours(c.work.minutes), of: c.work.hoursTo }), hot: Boolean(c.work.owed) },
    c.conversationId && { key: 'ai', to: '/ai-chat', state: { conversationId: c.conversationId }, label: t('menu.aiChat'), note: c.lawyer ? t('menu.onlyYou') : '' },
    !c.lawyer && { key: 'call', to: '/lawyers', state: { caseId: c.id }, label: t('menu.callLawyer'), note: t('menu.optional') },
  ].filter(Boolean);
};

export const clientRows = (c, t, language) => [
  chatRow(c.chat, t('menu.chat'), t),
  meetingRow(c.meeting, '/lawyer/consultations', t, language),
  ...c.matters.flatMap((m) => [
    m.shared && { key: `files-${m.id}`, to: `/lawyer/matters/${m.id}/case`, label: t('menu.files'), note: t('menu.filesOpen') },
    { key: `work-${m.id}`, to: `/lawyer/matters#m-${m.id}`, label: c.matters.length > 1 ? m.title : t('menu.hours'), note: m.status === 'offered' ? t('menu.waiting') : m.running ? t('menu.running') : t('menu.hoursOf', { n: hours(m.minutes), of: m.hoursTo }), hot: m.running },
  ]),
  c.deadline && { key: 'deadline', to: '/lawyer/deadlines', label: c.deadline.title, note: t('menu.until', { date: dayOf(c.deadline.dueAt, language) }), hot: near(c.deadline.dueAt) },
].filter(Boolean);

/** Данные меню общие для всех страниц: между переходами берутся из памяти и обновляются, когда пришла новость. */
export const useMenu = (role) => {
  const cache = useQueryClient();
  const userId = useSelector((s) => s.auth.user?.id);
  const on = Boolean(userId) && ['client', 'lawyer'].includes(role);
  const { data } = useQuery(['menu', userId], matterService.menu, { enabled: on, staleTime: 30000, refetchInterval: 60000, refetchOnWindowFocus: true, retry: false });
  useNews(() => { if (on) { cache.invalidateQueries(['menu', userId]); cache.invalidateQueries(['menu-chats', userId]); cache.invalidateQueries('matters'); } });
  return data;
};

/** Эскиз доски: столько листов, сколько на ней (до шести), по два ряда, связаны нитью — видно, что доска не пустая. */
export const BoardThumb = ({ n }) => {
  const k = Math.min(n, 6);
  const at = (i) => ({ x: 6 + Math.floor(i / 2) * 44 + (i % 2) * 14, y: 6 + (i % 2) * 20 });
  return (
    <svg className="mt-thumb" viewBox="0 0 150 44" aria-hidden="true">
      {Array.from({ length: k - 1 }, (_, i) => { const a = at(i); const b = at(i + 1); return <line key={`l${i}`} x1={a.x + 13} y1={a.y + 7} x2={b.x + 13} y2={b.y + 7} />; })}
      {Array.from({ length: k }, (_, i) => <rect key={i} x={at(i).x} y={at(i).y} width="26" height="14" rx="3" />)}
    </svg>
  );
};

/** Знак Case chain: два листа дела, связанные нитью — в меню видно, что это доска, а не ещё один раздел. */
export const ChainMark = () => (
  <svg className="mt-chain" viewBox="0 0 20 16" aria-hidden="true">
    <rect x="1" y="1.5" width="7" height="9" rx="1.5" />
    <rect x="12" y="5.5" width="7" height="9" rx="1.5" />
    <path d="M8 6c2.5 0 2 4 4 4" />
  </svg>
);

const Row = ({ rowKey, label, note, hot, on, onClick, sheets }) => (
  <li><button type="button" aria-current={on ? 'page' : undefined} onClick={onClick} title={label}>{rowKey === 'board' && <ChainMark />}<span>{label}</span>{note !== '' && note != null && <i className={hot ? 'hot' : undefined}>{note}</i>}</button>{sheets > 0 && <BoardThumb n={sheets} />}</li>
);

const Folder = ({ id, title, note, rows, open, on, here, go, onToggle }) => (
  <div className={`mt-folder${open ? ' open' : ''}`}>
    <button type="button" className="mt-head" aria-expanded={open} aria-current={on ? 'page' : undefined} onClick={onToggle} title={title}><span>{title}</span>{!open && note ? <i>{note}</i> : null}</button>
    {open && <ul id={`mt-${id}`}>{rows.map((r) => <Row key={r.key} rowKey={r.key} {...r} on={here(r)} onClick={() => go(r.to, r.state)} />)}</ul>}
  </div>
);

const MenuTree = ({ role, go: navigateTo, onInvite }) => {
  const { t, language } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const data = useMenu(role);
  const lawyer = role === 'lawyer';
  const go = navigateTo || ((to, state) => navigate(to, { state }));
  const items = (lawyer ? data?.clients : data?.cases) || [];
  const home = (item) => (lawyer ? `/lawyer/clients/${item.id}` : `/cases/${item.id}`);
  const rowsOf = (item) => (lawyer ? clientRows : caseRows)(item, t, language);
  const here = (r) => (r.state?.conversationId ? location.pathname === r.to && location.state?.conversationId === r.state.conversationId
    : !r.state && location.pathname + location.hash === r.to);
  // Открыта папка страницы, на которой человек стоит; иначе та, что была открыта последней; в первый раз — верхняя
  const key = `menu-open:${role}`;
  const [picked, setPicked] = useState(() => sessionStorage.getItem(key));
  const standing = items.find((item) => location.pathname === home(item) || rowsOf(item).some(here))?.id;
  useEffect(() => { if (standing) setPicked(standing); }, [standing]);
  useEffect(() => { if (picked != null) sessionStorage.setItem(key, picked); }, [picked, key]);
  const openId = picked ?? items[0]?.id;

  if (!data) return null;
  // дел ещё нет: папок нет, пустая доска — в пункте «Цепь дела» выше
  if (!lawyer && !items.length && !data.offers.length && !data.meetings.length) return null;
  const list = lawyer ? '/lawyer/clients' : '/cases';
  return (
    <section className="mt" aria-label={t(lawyer ? 'nav.clients' : 'nav.cases')}>
      <button type="button" className="mt-all" aria-current={location.pathname === list ? 'page' : undefined} onClick={() => go(list)}>{t(lawyer ? 'nav.clients' : 'nav.cases')}{data.total > items.length && <i>{data.total}</i>}</button>
      {lawyer && <button type="button" className="mt-add" onClick={() => onInvite()}><Icon name="plus" size={17} />{t('invite.open')}</button>}
      {!lawyer && data.offers.map((o) => <button key={o.id} type="button" className="mt-head loose" onClick={() => go('/cases')}><span>{o.title}</span><i className="hot">{t('menu.offer')}</i></button>)}
      {!lawyer && data.meetings.map((m) => { const row = meetingRow(m, '', t, language); return <button key={m.id} type="button" className="mt-head loose" onClick={() => go(`/consultations/${m.id}`)}><span>{m.lawyer || t('menu.meeting')}</span><i className={row.hot ? 'hot' : undefined}>{row.note}</i></button>; })}
      {items.map((item) => {
        const open = openId === item.id;
        const on = location.pathname === home(item) && !location.hash;
        return <Folder
          key={item.id} id={item.id} title={lawyer ? item.name : item.title} rows={rowsOf(item)} open={open} on={on} here={here} go={go}
          note={lawyer ? (item.chat?.unread ? t('menu.fresh', { n: item.chat.unread }) : item.matters.length > 1 ? t('menu.cases', { n: item.matters.length }) : '') : item.chat?.unread ? t('menu.fresh', { n: item.chat.unread }) : item.lawyer || ''}
          // первое нажатие открывает папку и её страницу, повторное — сворачивает
          onToggle={() => { if (open && on) { setPicked(''); return; } setPicked(item.id); go(home(item)); }} />;
      })}
      {lawyer && data.invites.map((i) => <button key={i.id} type="button" className="mt-head loose" onClick={() => onInvite(i)}><span>{i.clientName}</span><i>{t('menu.waiting')}</i></button>)}
    </section>
  );
};

/** «Цепь дела» в меню: внутри — дела, выбор дела открывает его доску. Дел нет — пункт ведёт на пустую доску. row — строка меню своей оболочки. */
export const BoardMenu = ({ go, row }) => {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const cases = useMenu('client')?.cases || [];
  const standing = /^\/cases\/[^/]+\/board$/.test(pathname) || pathname === '/case-chain';
  const [open, setOpen] = useState(standing);
  useEffect(() => { if (standing) setOpen(true); }, [standing]);
  if (!cases.length) return row({ onClick: () => go('/case-chain') });
  return (
    <div className="mt mt-boards">
      {row({ onClick: () => setOpen(!open), 'aria-expanded': open })}
      {open && <ul aria-label={t('menu.board')}>{cases.map((c) => <Row key={c.id} label={c.title} note={c.sheets ? t('menu.sheets', { n: c.sheets }) : ''} on={pathname === `/cases/${c.id}/board`} onClick={() => go(`/cases/${c.id}/board`)} />)}</ul>}
    </div>
  );
};

/** Беседы с ИИ, которые ещё не стали делом: те, что стали, лежат внутри своей папки. */
export const RecentChats = ({ search = '', className = 'mt-chat', limit = 12 }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const userId = useSelector((s) => s.auth.user?.id);
  const home = useSelector((s) => s.auth.role) === 'lawyer' ? '/lawyer/ai' : '/ai-chat';
  const { data } = useQuery(['menu-chats', userId], clientService.aiChat.getConversations, { enabled: Boolean(userId), staleTime: 30000, retry: false });
  const title = (c) => (c.title ? stripMarkdown(c.title) : t('ai.newChat'));
  const q = search.trim().toLowerCase();
  const [, redraw] = useState(0);
  useNews(() => redraw((n) => n + 1));
  const shown = (Array.isArray(data) ? data : []).filter(notGone).filter((c) => (q ? title(c).toLowerCase().includes(q) : !c.clientCase)).slice(0, limit);
  if (!shown.length) return null;
  return <>
    {className === 'mt-chat' && <div className="mt-label">{t('menu.chats')}</div>}
    {shown.map((c) => (
      <SwipeRow key={c.id} danger label={t('swipe.remove')} onSwipe={() => removeChat(c.id, t)}>
        <button type="button" className={className} title={title(c)} onClick={() => navigate(home, { state: { conversationId: c.id } })}><span>{title(c)}</span></button>
      </SwipeRow>
    ))}
  </>;
};

export default MenuTree;
