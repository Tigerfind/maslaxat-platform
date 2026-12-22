import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { SwipeableDrawer } from '@mui/material';
import Icon from '../UI/Icon';
import SlideMenu from '../UI/SlideMenu';
import SwipeRow from '../UI/SwipeRow';
import Logo from '../Brand/Logo';
import NotificationCenter from '../UI/NotificationCenter';
import { menuFor, useDarkMode } from './GlassShell';
import MenuTree, { BoardMenu, RecentChats, useMenu } from './MenuTree';
import InviteClient from '../Matters/InviteClient';
import { readStage } from '../../utils/clientStage';
import { useTranslation } from '../../i18n';
import './phone.css';

/**
 * Обвязка кабинета клиента и юриста на телефоне: стеклянные кнопки и название сверху, меню с беседами слева, листы действий снизу.
 * Страница идёт под стеклом на весь экран. На планшете и компьютере этих частей нет.
 */

/** Окно сужается под клавиатуру: iOS не меняет высоту страницы, только видимую область. */
let watching = 0; // меню и страница следят вместе: размеры снимает последний
let full = 0; // самая большая высота при ширине wide: общая, иначе меню, открытое при клавиатуре, приняло бы сжатое окно за полное
let wide = 0;
export const useVisibleArea = (on) => {
  useEffect(() => {
    const view = window.visualViewport;
    if (!on || !view) return undefined;
    const root = document.documentElement;
    // клавиатуру узнаём по потере высоты от самой большой, что видели при этой ширине:
    // в приложении окно сжимается целиком (innerHeight падает вместе с видимой областью), и сравнение с innerHeight её не замечало
    let timer;
    const fit = () => {
      if (view.width !== wide) { wide = view.width; full = window.innerHeight; }
      full = Math.max(full, view.height);
      root.style.setProperty('--ai-h', `${view.height}px`);
      root.style.setProperty('--ai-top', `${view.offsetTop}px`);
      root.toggleAttribute('data-keyboard', full - view.height > 120);
    };
    // iOS иногда сообщает новую высоту раньше, чем клавиатура встала: пересчитываем ещё раз после её выезда
    const later = () => { clearTimeout(timer); timer = setTimeout(fit, 350); };
    fit();
    watching += 1;
    view.addEventListener('resize', fit);
    view.addEventListener('scroll', fit);
    window.addEventListener('focusin', later);
    window.addEventListener('focusout', later);
    return () => {
      clearTimeout(timer); // иначе высота вернётся уже на следующей странице
      view.removeEventListener('resize', fit);
      view.removeEventListener('scroll', fit);
      window.removeEventListener('focusin', later);
      window.removeEventListener('focusout', later);
      watching -= 1;
      if (watching) return;
      root.style.removeProperty('--ai-h');
      root.style.removeProperty('--ai-top');
      root.removeAttribute('data-keyboard');
    };
  }, [on]);
};

/** Без onTitle название — просто подпись; right — что стоит справа вместо «нового чата». */
export const PhoneTop = ({ title, menuOpen, onMenu, onTitle, onNew, right }) => {
  const { t } = useTranslation();
  return (
    <header className="aip-top">
      <button type="button" className="aip-round" onClick={onMenu} aria-label={t('nav.menu')} aria-expanded={menuOpen}><Icon name="menu" size={22} /></button>
      {title && onTitle ? (
        <button type="button" className="aip-title" onClick={onTitle} aria-haspopup="dialog"><span>{title}</span><Icon name="chevron" size={16} /></button>
      ) : title ? <span className="aip-title"><span>{title}</span></span> : <span />}
      {right || <button type="button" className="aip-round" onClick={onNew} aria-label={t('ai.newChat')}><Icon name="edit" size={21} /></button>}
    </header>
  );
};

export const PhoneMenu = ({ id, open, onOpen, onClose, role, active, search: query, onSearch, children }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useSelector((s) => s.auth.user);
  const [dark, toggleDark] = useDarkMode();
  const [stage, setStage] = useState(() => readStage(user?.id));
  useEffect(() => { if (open) setStage(readStage(user?.id)); }, [open, user?.id]);
  const [own, setOwn] = useState('');
  const search = query ?? own;
  const name = user?.name || '';
  useVisibleArea(open); // поиск внизу поднимается над клавиатурой
  const [invite, setInvite] = useState(null);
  const go = (key, state) => { onClose(); navigate(key, state ? { state } : undefined); };
  const items = menuFor(role, stage, active);
  const today = useMenu(role)?.requests || 0;
  const row = (n, own) => <button key={n.key} type="button" className="aip-row" aria-current={n.key === active ? 'page' : undefined} onClick={() => go(n.key)} {...own}>{n.mark && <Icon name={n.mark} size={20} />}<span>{t(n.tKey)}</span>{n.key === '/lawyer/dashboard' && today > 0 && <i aria-label={t('menu.requests', { n: today })}>{today}</i>}</button>;
  return (<>
    {invite && <InviteClient invite={invite.id ? invite : null} onClose={() => setInvite(null)} />}
    <SlideMenu id={id} open={open} onOpen={onOpen} onClose={onClose} className="aip-menu">
      <div className="aip-menu-head">
        <button type="button" className="menu-home" onClick={() => (role === 'lawyer' ? go('/lawyer/dashboard') : go('/ai-chat', { fresh: Date.now() }))} aria-label="eMaslaXat"><Logo height={28} tile={role === 'lawyer'} /></button>
        {children && <NotificationCenter />}
        <button type="button" className="aip-round aip-me" onClick={() => go(role === 'lawyer' ? '/lawyer/profile/edit' : '/profile')} aria-label={`${t('nav.profile')}: ${name}`}>{(name.charAt(0) || 'К').toUpperCase()}</button>
      </div>
      <div className="aip-menu-list">
        {!search && <nav aria-label={t('nav.mainNavigation')}>
          {items.filter((n) => !n.place).map((n) => (n.boards ? <BoardMenu key={n.key} go={go} row={(own) => row(n, own)} /> : row(n)))}
          <MenuTree role={role} go={go} onInvite={(i = {}) => { onClose(); setInvite(i); }} />
        </nav>}
        <div className="aip-chats">{children || <RecentChats search={search} className="aip-row" limit={50} />}</div>
        {!search && <div className="aip-menu-more">
          {items.filter((n) => n.place === 'foot').map((n) => row(n))}
          <button type="button" className="aip-row" onClick={() => go('/help')}><span>{t('nav.support')}</span></button>
          <button type="button" className="aip-row" onClick={toggleDark} aria-pressed={dark}><span>{t('nav.theme')}</span><Icon name={dark ? 'sun' : 'moon'} size={18} /></button>
        </div>}
      </div>
      <div className="aip-menu-foot">
        <button type="button" className="aip-round" onClick={() => go('/settings')} aria-label={t('nav.settings')}><Icon name="settings" size={21} /></button>
        <label className="aip-search">
          <input type="search" value={search} onChange={(e) => (onSearch || setOwn)(e.target.value)} placeholder={t('ai.searchConversations')} aria-label={t('ai.searchConversations')} enterKeyHint="search" />
        </label>
        <button type="button" className="aip-round aip-ask" onClick={() => go(role === 'lawyer' ? '/lawyer/ai' : '/ai-chat', { fresh: Date.now() })} aria-label={t('menu.ask')}><Icon name="edit" size={21} /></button>
      </div>
    </SlideMenu>
  </>);
};

/** Лист снизу: tiles — крупные плитки в ряд, rows — строки. Пункт: { icon, label, onClick, on, danger }; без icon — выбор из списка: count и галочка справа. */
export const PhoneSheet = ({ open, onClose, label, tiles = [], rows = [], note }) => {
  const item = (x, className) => (
    <button
      key={x.label} type="button" aria-pressed={x.on} className={`${className}${x.danger ? ' danger' : ''}`}
      onClick={() => { onClose(); x.onClick(); }}
    >{x.icon && <Icon name={x.icon} size={className === 'aip-tile' ? 26 : 22} />}<span>{x.label}</span>{!x.icon && <i>{x.count}{x.on && <Icon name="check" size={20} />}</i>}</button>
  );
  return (
    <SwipeableDrawer anchor="bottom" open={open} onClose={onClose} onOpen={() => {}} disableSwipeToOpen slotProps={{ backdrop: { className: 'aip-dim' } }} PaperProps={{ className: 'aip-sheet', role: 'dialog', 'aria-label': label }}>
      <i aria-hidden="true" className="aip-grip" />
      {tiles.length > 0 && <div className="aip-tiles">{tiles.map((x) => item(x, 'aip-tile'))}</div>}
      {rows.filter(Boolean).map((x) => item(x, 'aip-row'))}
      {note && <p>{note}</p>}
    </SwipeableDrawer>
  );
};

/** Одно поле внизу страницы со списком: печатаешь — список сужается, тем же текстом можно спросить ИИ. «+» добавляет. */
export const PhoneDock = ({ value, onChange, addLabel, onAdd, icon = 'plus' }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  useVisibleArea(true);
  const text = value.trim();
  return (
    <form className="aip-dock" onSubmit={(e) => { e.preventDefault(); e.currentTarget.querySelector('input').blur(); }}>
      {text && <button type="button" className="aip-end wide" onClick={() => navigate('/ai-chat', { state: { autoSend: text } })}><span>{t('cmd.ask', { text })}</span><Icon name="up" size={18} /></button>}
      <button type="button" className={icon === 'plus' ? 'aip-add' : undefined} onClick={onAdd} aria-label={addLabel}><Icon name={icon} size={22} /></button>
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={t('cmd.findAsk')} aria-label={t('cmd.findAsk')} enterKeyHint="search" />
      {value && <button type="button" onClick={() => onChange('')} aria-label={t('common.clear')}><Icon name="close" size={18} /></button>}
    </form>
  );
};

/** Строка списка: нажатие открывает, «ещё» показывает действия листом, смахнуть влево — частое действие сразу (swipe: { label, onSwipe, danger }). */
export const PhoneItem = ({ title, note, onOpen, onMore, swipe }) => {
  const { t } = useTranslation();
  return (
    <li>
      <SwipeRow off={!swipe} {...swipe}>
        <button type="button" className="aip-item" onClick={onOpen}><b>{title}</b><span>{note}</span></button>
        <button type="button" className="aip-mini" onClick={onMore} aria-label={`${t('ai.more')}: ${title}`}><Icon name="more" size={22} /></button>
      </SwipeRow>
    </li>
  );
};

export const PhoneActions = ({ copied, helpful, canRate, onCopy, onRate, onMore }) => {
  const { t } = useTranslation();
  const button = (icon, label, onClick, on) => <button type="button" className="aip-mini" aria-label={label} aria-pressed={on} onClick={onClick}><Icon name={icon} size={20} /></button>;
  return (
    <div className="aip-acts">
      {button(copied ? 'check' : 'copy', t(copied ? 'ai.copied' : 'ai.copy'), onCopy)}
      {canRate && button('thumbUp', t('ai.helped'), () => onRate(true), helpful === true)}
      {canRate && button('thumbDown', t('ai.notHelped'), () => onRate(false), helpful === false)}
      {button('more', t('ai.more'), onMore)}
    </div>
  );
};
