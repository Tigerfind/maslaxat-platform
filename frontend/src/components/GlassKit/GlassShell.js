import React, { useState, useEffect, useCallback } from 'react';
import Icon from '../UI/Icon';
import { useNavigate, useLocation } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { useMediaQuery } from '@mui/material';
import {
  GridViewOutlined, GavelOutlined, CalendarMonthOutlined, DescriptionOutlined, ReceiptLongOutlined, ForumOutlined, SettingsOutlined, HelpOutlineOutlined, LogoutOutlined, AccountBalanceWalletOutlined, PeopleAltOutlined, StarBorderOutlined, WorkspacePremiumOutlined,
} from '../UI/iconSet';
import { logout } from '../../store/slices/authSlice';
import { useTranslation } from '../../i18n';
import LanguageSwitcher from '../LanguageSwitcher';
import NotificationCenter from '../UI/NotificationCenter';
import MobileBottomNav from '../UI/MobileBottomNav';
import CommandBar from '../UI/CommandBar';
import clientService from '../../services/clientService';
import { readStage, markStage, stageOf } from '../../utils/clientStage';
import SupportFAB from '../UI/SupportFAB';
import PendingPromo from '../PendingPromo';
import Logo from '../Brand/Logo';
import PlanMoment, { PlanBadge } from '../Plan/PlanMoment';
import RunningTimer from '../Matters/RunningTimer';
import Splitter from '../UI/Splitter';
import SlideMenu from '../UI/SlideMenu';
import MenuTree, { BoardMenu, RecentChats, useMenu } from './MenuTree';
import InviteClient from '../Matters/InviteClient';
import { PhoneDock, PhoneMenu, PhoneSheet, PhoneTop } from './PhoneChrome';

/** Nav config per role. key = route, matched against location for active state. */
export const NAV = {
  // place: где пункт стоит — ask — кнопка «Новый вопрос», tree — папки (MenuTree), foot — внизу; без place — строка сверху, под вопросом; mark — её значок
  // after: пункт появляется, когда он нужен — 'case' с первым делом (utils/clientStage)
  client: [
    { key: '/ai-chat', place: 'ask', tKey: 'menu.ask' },
    { key: '/lawyers', tKey: 'nav.findLawyer', mark: 'people' },
    { key: '/case-chain', tKey: 'menu.board', mark: 'chain', boards: true },
    { key: '/calc', tKey: 'nav.groupTools', mark: 'layers' },
    { key: '/cases', place: 'tree', after: 'case', tKey: 'nav.cases' },
  ],
  lawyer: [
    { key: '/lawyer/dashboard', tKey: 'menu.today', mark: 'grid' },
    { key: '/lawyer/ai', tKey: 'nav.aiChat', mark: 'chat' },
    { key: '/lawyer/consultations', tKey: 'menu.calendar', mark: 'calendar' },
    { key: '/lawyer/clients', place: 'tree', tKey: 'nav.clients' },
    { key: '/lawyer/templates', tKey: 'menu.tools', mark: 'layers' },
    { key: '/lawyer/profile/edit', place: 'foot', tKey: 'menu.office' },
  ],
  admin: [
    { key: '/admin/dashboard', tKey: 'nav.dashboard', icon: <GridViewOutlined sx={{ fontSize: 20 }} /> },
    { key: '/admin/lawyers', group: 'nav.groupManage', tKey: 'nav.lawyers', icon: <GavelOutlined sx={{ fontSize: 20 }} /> },
    { key: '/admin/users', tKey: 'nav.users', icon: <PeopleAltOutlined sx={{ fontSize: 20 }} /> },
    { key: '/admin/consultations', tKey: 'adminConsult.title', icon: <CalendarMonthOutlined sx={{ fontSize: 20 }} /> },
    { key: '/admin/support', tKey: 'nav.requests', icon: <ForumOutlined sx={{ fontSize: 20 }} /> },
    { key: '/admin/specializations', group: 'nav.groupCatalog', tKey: 'admin.specializations', icon: <DescriptionOutlined sx={{ fontSize: 20 }} /> },
    { key: '/admin/promos', tKey: 'admin.promos', icon: <ReceiptLongOutlined sx={{ fontSize: 20 }} /> },
    { key: '/admin/reviews', tKey: 'nav.reviews', icon: <StarBorderOutlined sx={{ fontSize: 20 }} /> },
    { key: '/admin/finance', group: 'nav.groupMoney', tKey: 'adminFinance.title', icon: <AccountBalanceWalletOutlined sx={{ fontSize: 20 }} /> },
    { key: '/admin/subscriptions', tKey: 'adminSubs.title', icon: <WorkspacePremiumOutlined sx={{ fontSize: 20 }} /> },
  ],
};

// Кабинет юриста по умолчанию тёмный («пульт»); выбор человека важнее и запоминается.
// У юриста своя запись темы: старый выбор «светлая» из общего кабинета не должен прятать тёмный пульт
export const themeKey = () => (localStorage.getItem('role') === 'lawyer' ? 'theme-lawyer' : 'theme');
export const storedDark = () => (localStorage.getItem(themeKey()) || (themeKey() === 'theme' ? 'light' : 'dark')) === 'dark';
export function useDarkMode() {
  const key = themeKey();
  const [dark, setDark] = useState(storedDark);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem(key, dark ? 'dark' : 'light');
  }, [dark, key]);
  return [dark, () => setDark((d) => !d)];
}

// Активный пункт: ромб слева (styles/glass.css) и тёмное слово, без плашки у клиента и юриста.
const navBtnStyle = (active) => ({
  position: 'relative',
  width: '100%',
  minHeight: 40,
  display: 'flex',
  alignItems: 'center',
  gap: 12,
  padding: '0 12px',
  background: active ? 'var(--nav-active)' : 'transparent',
  border: 'none',
  borderRadius: 'var(--radius)',
  fontFamily: 'inherit',
  fontSize: 14,
  lineHeight: '20px',
  textAlign: 'left',
  color: active ? 'var(--accent-dark)' : 'var(--text2)',
  cursor: 'pointer',
  fontWeight: active ? 600 : 500,
  transition: 'background-color 0.15s, color 0.15s',
});
const groupLabelStyle = { margin: '20px 12px 8px', fontSize: 12, fontWeight: 500, color: 'var(--text3)' };

const navHoverIn = (e, active) => {
  if (!active) e.currentTarget.style.background = 'var(--nav-hover)';
};
const navHoverOut = (e, active) => {
  if (!active) e.currentTarget.style.background = 'transparent';
};

// Пункт меню — раздел, а соседние страницы стоят вкладками внутри него: [путь, подпись, ступень клиента].
export const SUBTABS = {
  '/cases': [['/cases', 'nav.cases'], ['/deadlines', 'nav.deadlines', 'case'], ['/consultations', 'nav.consultations', 'lawyer'], ['/messages', 'nav.messages', 'lawyer'], ['/payments', 'nav.payments', 'lawyer']],
  '/lawyers': [['/lawyers', 'nav.findLawyer'], ['/my-lawyers', 'nav.myLawyers', 'lawyer']],
  '/calc': [['/calc', 'nav.calc'], ['/compare', 'nav.compare'], ['/draft', 'draft.title'], ['/documents', 'nav.documents']],
  '/lawyer/consultations': [['/lawyer/consultations', 'menu.meetings'], ['/lawyer/deadlines', 'nav.deadlines'], ['/lawyer/schedule', 'menu.officeHours']],
  '/lawyer/clients': [['/lawyer/clients', 'nav.clients'], ['/lawyer/matters', 'nav.matters']],
  '/lawyer/templates': [['/lawyer/templates', 'nav.templates'], ['/lawyer/calc', 'nav.calc'], ['/lawyer/compare', 'nav.compare']],
  '/lawyer/profile/edit': [['/lawyer/profile/edit', 'nav.profile'], ['/lawyer/analytics', 'nav.analytics'], ['/lawyer/reviews', 'nav.reviews']],
};
export const sectionOf = (role, key) => Object.keys(SUBTABS).find((p) => SUBTABS[p].some(([k]) => k === key)) || key;
export const tabsFor = (role, stage = {}, pageKey) => {
  const tabs = (SUBTABS[sectionOf(role, pageKey)] || []).filter(([k, , after]) => !after || stage[after] || k === pageKey);
  return tabs.length > 1 ? tabs : [];
};

// командная строка находит и страницы-вкладки, которых нет в меню
const commandsOf = (role) => [...NAV[role], ...NAV[role].flatMap(({ key }) => (SUBTABS[key] || []).slice(1).map(([k, tKey]) => ({ key: k, tKey })))];

// У клиента пункты с after скрыты, пока ступень не открыта; раздел, где человек стоит, виден всегда
export const menuFor = (role, stage = {}, activeKey) => {
  const items = NAV[role] || NAV.client;
  return role === 'client' ? items.filter((n) => !n.after || stage[n.after] || n.key === activeKey) : items;
};

// side — своё содержимое под меню (беседы чата): меню тогда плотнее, ширину панели можно менять
// Телефон клиента и юриста: views — виды страницы в листе под её названием, dock — поле внизу (null — внизу ничего)
/**
 * GlassShell — persistent sidebar + topbar chrome from the ClaudeDesign mockups.
 * Every migrated client page renders its content inside <GlassShell>.
 */
const GlassShell = ({ active, title, subtitle, role: roleProp = 'client', focus = false, bare = false, views = [], dock, side, children }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const { user, role: authRole } = useSelector((s) => s.auth);
  const { t } = useTranslation();
  const isDesktop = useMediaQuery('(min-width:1024px)');
  // focus: страница просит всю ширину (чат ИИ) — меню уходит в выдвижную панель, как на телефоне
  const wideNav = isDesktop && !focus;
  const [dark, toggleDark] = useDarkMode();
  const role = authRole || roleProp;
  // Профиль по роли (у юриста своя страница, у клиента — /profile)
  const small = useMediaQuery('(max-width:600px)');
  const isPhone = small && role !== 'admin' && !bare;
  const profilePath = role === 'lawyer' ? '/lawyer/profile/edit' : role === 'admin' ? '/admin/dashboard' : '/profile';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [viewsOpen, setViewsOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const openCmd = useCallback(() => setCmdOpen(true), []);

  const navItems = NAV[role] || NAV.client;
  const plain = role !== 'admin'; // у клиента и юриста свои тонкие значки только у верхних строк; у админа по-старому
  // Иконка вкладки по роли: у юриста тёмная, чтобы кабинеты различались и среди вкладок.
  useEffect(() => {
    const link = document.querySelector('link[rel="icon"][type="image/svg+xml"]');
    if (!link || role !== 'lawyer') return undefined;
    const was = link.getAttribute('href');
    link.setAttribute('href', '/app-icon-dark.svg');
    return () => link.setAttribute('href', was);
  }, [role]);
  useEffect(() => { document.documentElement.setAttribute('data-role', role); }, [role]);
  const pageKey = active || location.pathname;
  const activeKey = sectionOf(role, pageKey);

  // Клиент начинает с короткого меню: вопрос ИИ, документы, инструменты. Разделы дела и юриста появляются по мере надобности.
  const [stage, setStage] = useState(() => readStage(user?.id));
  useEffect(() => {
    const sync = () => setStage(readStage(user?.id));
    sync();
    const open = (e) => markStage(user?.id, { [e.detail]: true });
    window.addEventListener('client-stage', sync);
    window.addEventListener('client-stage-open', open);
    return () => { window.removeEventListener('client-stage', sync); window.removeEventListener('client-stage-open', open); };
  }, [user?.id]);
  useEffect(() => {
    if (role !== 'client' || !user?.id) return;
    const after = SUBTABS[activeKey]?.find(([k]) => k === pageKey)?.[2] || navItems.find((n) => n.key === activeKey)?.after;
    if (after && !stage[after]) { markStage(user.id, { [after]: true }); return; } // человек уже здесь — значит, раздел ему нужен
    // Обзор отмечает ступени сам; с других страниц спрашиваем сервер, но не чаще раза в минуту
    if ((stage.case && stage.lawyer) || activeKey === '/dashboard' || Date.now() - Number(sessionStorage.getItem('client-stage-at')) < 60000) return;
    sessionStorage.setItem('client-stage-at', Date.now());
    clientService.dashboard.getDashboard().then((d) => markStage(user.id, stageOf(d))).catch(() => {});
  }, [role, user?.id, activeKey, pageKey, navItems, stage]);
  const menuItems = menuFor(role, stage, activeKey);
  const [invite, setInvite] = useState(null); // у юриста: {} — новое приглашение, запись — уже отправленное
  // ?invite=1 открывает приглашение с любой страницы юриста (первый шаг на пустом пульте, командная строка)
  useEffect(() => {
    if (role !== 'lawyer' || !new URLSearchParams(location.search).has('invite')) return;
    setInvite({});
    navigate(location.pathname, { replace: true });
  }, [role, location.search, location.pathname, navigate]);
  // Число ближайших сроков на вкладке: один лёгкий запрос, только в разделе «Мои дела»
  const [due, setDue] = useState(0);
  useEffect(() => {
    if (role !== 'client' || activeKey !== '/cases') return undefined;
    const stop = new AbortController();
    clientService.cabinet.getDeadlines({ status: 'upcoming', limit: 1 }, { signal: stop.signal }).then((d) => setDue(d.total || 0)).catch(() => {});
    return () => stop.abort();
  }, [role, activeKey, pageKey]);

  // У клиента и юриста меню лежит прямо на фоне, а рабочая область — один лист стекла
  // (переменные --shell-bg/--side-*/--head-bg в конце styles/glass.css); у админа всё сплошное.
  const auroraBg = 'var(--side-bg, var(--canvas))';
  const sideBorder = 'var(--side-brd, var(--border))';

  // на странице одного дела, встречи или клиента вкладки раздела не нужны: рядом раскрыта его папка
  const sections = /^\/(cases|consultations|lawyer\/clients|lawyer\/matters)\/./.test(location.pathname) ? [] : tabsFor(role, stage, pageKey);
  const view = views.find((v) => v.on);
  // разделы и виды — одним списком; раздел, у которого есть свои виды, в списке заменён ими
  const choices = [...views, ...sections.filter(([key]) => !(views.length && key === pageKey)).map(([key, tKey]) => ({ label: t(tKey), on: key === pageKey, count: key === '/deadlines' && due > 0 ? due : undefined, onClick: () => go(key) }))];

  const go = (key, state) => { navigate(key, state ? { state } : undefined); setDrawerOpen(false); };
  const ask = () => go('/ai-chat', { fresh: Date.now() });
  const today = useMenu(role)?.requests || 0; // новые записи, на которые юрист ещё не ответил
  const navRow = (n, own) => {
    const isActive = activeKey === n.key;
    return (
      <button key={n.key} type="button" onClick={() => go(n.key)} className={isActive ? 'nav-active' : undefined} style={navBtnStyle(isActive)} aria-current={isActive ? 'page' : undefined}
        onMouseEnter={(e) => navHoverIn(e, isActive)} onMouseLeave={(e) => navHoverOut(e, isActive)} {...own}>
        {!plain && <span style={{ display: 'flex', width: 20, height: 20 }}>{n.icon}</span>}
        {n.mark && <Icon name={n.mark} size={18} />}
        <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t(n.tKey)}</span>
        {n.key === '/lawyer/dashboard' && today > 0 && <span style={{ color: 'var(--accent-dark)', fontWeight: 600 }} aria-label={t('menu.requests', { n: today })}>{today}</span>}
      </button>
    );
  };
  const handleLogout = () => { dispatch(logout()); navigate('/login'); };

  const sidebar = (
    <aside
      style={{
        zIndex: 3, width: !wideNav ? '100%' : side ? 'clamp(220px, var(--w-side, 264px), 420px)' : 240, flexShrink: 0,
        background: auroraBg,
        borderRight: `1px solid ${sideBorder}`, display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0,
        position: wideNav ? 'sticky' : 'relative', top: 0, left: 0,
        paddingTop: wideNav ? 'env(safe-area-inset-top)' : 0,
        paddingLeft: wideNav ? 'env(safe-area-inset-left)' : 0,
      }}
    >
      <div style={{ height: 64, flexShrink: 0, padding: '0 24px', borderBottom: `1px solid ${sideBorder}`, display: 'flex', alignItems: 'center' }}>
        {plain ? <button type="button" className="menu-home" onClick={() => (role === 'lawyer' ? go('/lawyer/dashboard') : ask())} aria-label="eMaslaXat"><Logo height={30} tile={role === 'lawyer'} /></button> : <Logo height={30} tile />}
      </div>
      {side && wideNav && <Splitter name="side" edge="right" min={220} max={420} keep={720} label={t('nav.resize')} />}
      <nav aria-label={t('nav.mainNavigation')} className={side ? 'nav-tight' : undefined} style={{ flex: side ? '0 1 auto' : 1, minHeight: 0, padding: side ? '8px 12px' : '12px 12px 16px', display: 'flex', flexDirection: 'column', gap: side ? 0 : 4, overflowY: 'auto' }}>
        {role === 'client' && <button type="button" className="menu-ask" data-close-menu onClick={ask}><Icon name="plus" size={18} />{t('menu.ask')}</button>}
        {menuItems.filter((n) => !n.place).map((n) => <React.Fragment key={n.key}>{n.group && <div style={groupLabelStyle}>{t(n.group)}</div>}{n.boards ? <BoardMenu go={go} row={(own) => navRow(n, own)} /> : navRow(n)}</React.Fragment>)}
        {plain && <MenuTree role={role} go={go} onInvite={(i = {}) => { setDrawerOpen(false); setInvite(i); }} />}
        {role === 'client' && !side && <div style={{ marginTop: 10 }}><RecentChats /></div>}
      </nav>
      {side && <div className="nav-side" onClick={(e) => { if (e.target.closest('[data-close-menu]')) setDrawerOpen(false); }}>{side}</div>}
      {role === 'lawyer' && <div className="mt-foot" style={{ borderTop: `1px solid ${sideBorder}` }}>{menuItems.filter((n) => n.place === 'foot').map((n) => navRow(n))}</div>}
      <div className={plain ? 'nav-foot' : undefined} style={{ padding: '12px', borderTop: plain ? 0 : `1px solid ${sideBorder}`, display: 'flex', flexDirection: 'column', gap: 4 }}>
        <button onClick={() => go('/settings')} aria-current={activeKey === '/settings' ? 'page' : undefined} style={navBtnStyle(activeKey === '/settings')}
          onMouseEnter={(e) => navHoverIn(e, activeKey === '/settings')} onMouseLeave={(e) => navHoverOut(e, activeKey === '/settings')}>
          {!plain && <span style={{ display: 'flex', width: 20, height: 20 }}><SettingsOutlined sx={{ fontSize: 20 }} /></span>}<span>{t('nav.settings')}</span>
        </button>
        {role !== 'admin' && <button onClick={() => go('/help')} aria-current={activeKey === '/help' ? 'page' : undefined} style={navBtnStyle(activeKey === '/help')}
          onMouseEnter={(e) => navHoverIn(e, activeKey === '/help')} onMouseLeave={(e) => navHoverOut(e, activeKey === '/help')}>
          {!plain && <span style={{ display: 'flex', width: 20, height: 20 }}><HelpOutlineOutlined sx={{ fontSize: 20 }} /></span>}<span>{t('nav.support')}</span>
        </button>}
        {/* Выход — обычный минимальный пункт, как остальные */}
        <button
          onClick={handleLogout}
          style={navBtnStyle(false)}
          onMouseEnter={(e) => navHoverIn(e, false)}
          onMouseLeave={(e) => navHoverOut(e, false)}
        >
          {!plain && <span style={{ display: 'flex', width: 20, height: 20 }}><LogoutOutlined sx={{ fontSize: 20 }} /></span>}<span>{t('nav.logout')}</span>
        </button>
      </div>
    </aside>
  );

  const menu = { id: 'glass-shell-navigation', open: drawerOpen, onOpen: () => setDrawerOpen(true), onClose: () => setDrawerOpen(false) };

  return (
    <div className={isPhone ? 'glass-shell aip-shell' : 'glass-shell'} style={{ position: 'relative', display: 'flex', overflow: 'hidden', background: 'var(--shell-bg, var(--canvas))', color: 'var(--text)', '--mobile-bottom-nav-height': '64px' }}>
      {wideNav && sidebar}
      {isPhone && <>
        <PhoneTop title={view?.label || title} onTitle={choices.length > 1 ? () => setViewsOpen(true) : undefined} menuOpen={drawerOpen} onMenu={() => setDrawerOpen(true)} right={<span className="aip-right">{role === 'lawyer' && !['/lawyer/matters', '/lawyer/dashboard'].includes(activeKey) && <RunningTimer />}<NotificationCenter /></span>} />
        <PhoneSheet open={viewsOpen} onClose={() => setViewsOpen(false)} label={title} rows={choices} />
        {dock && <PhoneDock {...dock} />}
      </>}
      {/* bare: своё меню принесла страница (чат на телефоне) */}
      {!wideNav && !bare && (small && plain
        ? <PhoneMenu {...menu} role={role} active={activeKey} />
        : <SlideMenu {...menu}>{sidebar}</SlideMenu>)}

      {/* MAIN COLUMN */}
      <div className="glass-shell-sheet" style={{ position: 'relative', zIndex: 2, flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
        {/* bare: у страницы своя шапка и своё меню (чат ИИ на телефоне) */}
        {!bare && !isPhone && <header className="glass-shell-header"
          style={{
            minHeight: 64, flexShrink: 0, background: 'var(--head-bg, var(--canvas))',
            borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 20,
            padding: 'calc(10px + env(safe-area-inset-top)) calc(32px + env(safe-area-inset-right)) 10px calc(32px + env(safe-area-inset-left))',
          }}
        >
          <div className="glass-shell-title" style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0, flex: 1 }}>
            {!wideNav && (
              <button onClick={() => setDrawerOpen(true)} aria-label={t('nav.menu')} aria-expanded={drawerOpen} aria-controls="glass-shell-navigation" style={{ width: 44, height: 44, flexShrink: 0, borderRadius: 'var(--radius)', border: '1px solid var(--border)', background: 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text2)', cursor: 'pointer' }}>
                <Icon name="menu" size={22} />
              </button>
            )}
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 20, lineHeight: '28px', fontWeight: 600, color: 'var(--text)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</div>
              {subtitle && <div title={typeof subtitle === 'string' ? subtitle : undefined} style={{ fontSize: 13, lineHeight: '18px', color: 'var(--text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{subtitle}</div>}
            </div>
          </div>
          <div className="glass-shell-actions" style={{ display: 'flex', alignItems: 'center', gap: 14, flexShrink: 0 }}>
            <button className="glass-shell-theme" onClick={toggleDark} aria-label={t('nav.theme')} aria-pressed={dark} title={t('nav.theme')} style={{ width: 44, height: 44, borderRadius: 'var(--radius)', border: '1px solid var(--border)', background: 'var(--card-glass)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text2)', cursor: 'pointer' }}>
              <Icon name={dark ? 'sun' : 'moon'} size={19} />
            </button>
            {isDesktop && <button type="button" className="cmd-key" onClick={openCmd} aria-label={t('cmd.title')}><Icon name="search" size={18} />{t('cmd.find')}<kbd>Ctrl K</kbd></button>}
            {isDesktop && <LanguageSwitcher variant="dropdown" />}
            {role === 'lawyer' && !['/lawyer/matters', '/lawyer/dashboard'].includes(activeKey) && <RunningTimer />}
            <NotificationCenter />
            <button onClick={() => navigate(profilePath)} aria-label={t('nav.profile')} style={{ display: 'flex', alignItems: 'center', gap: 11, paddingLeft: 6, background: 'transparent', border: 'none', cursor: 'pointer', fontFamily: 'inherit' }}>
              <div style={{ width: 40, height: 40, borderRadius: '50%', background: 'var(--nav-active)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--accent-dark)', fontSize: 15, fontWeight: 600 }}>
                {(user?.name?.charAt(0) || 'К').toUpperCase()}
              </div>
              <PlanBadge />
            </button>
          </div>
        </header>}

        {/* SCROLLABLE CONTENT */}
        <main className="screen" aria-label={title} style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', padding: '28px 32px 48px' }}>
          {!isPhone && sections.length > 0 && (
            <div className="console-tabs" role="tablist" style={{ maxWidth: 1180, margin: '0 auto 16px' }}>
              {sections.map(([key, tKey]) => <button key={key} type="button" role="tab" className="console-tab" aria-selected={key === pageKey} onClick={() => go(key)}>{t(tKey)}{key === '/deadlines' && due > 0 && <i>{due}</i>}</button>)}
            </div>
          )}
          {role !== 'admin' && !bare && <PendingPromo />}
          {children}
        </main>
      </div>

      {invite && <InviteClient invite={invite.id ? invite : null} onClose={() => setInvite(null)} />}
      {(isDesktop || role === 'admin') && pageKey !== '/case-chain' && <SupportFAB />}
      {(role === 'client' || role === 'lawyer') && <PlanMoment />}
      {role === 'admin' && <MobileBottomNav />}
      <CommandBar role={role} navItems={plain ? commandsOf(role) : navItems} activeKey={pageKey} open={cmdOpen} onOpen={openCmd} onClose={() => setCmdOpen(false)} bar={role !== 'admin' && !/\/ai/.test(pageKey || '') && !(isPhone && dock !== undefined)} />

      {/* На мобиле оставляем место под фиксированную нижнюю панель (MobileBottomNav ~64px),
          чтобы последний ряд контента не уходил под неё. */}
      <style>{`@media (max-width: 1023px){ .screen { padding: 20px max(16px, env(safe-area-inset-right)) calc(var(--mobile-bottom-nav-height) + 24px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left)) !important; overflow-x:hidden; } } @media(max-width:480px){.glass-shell-header{gap:4px !important;padding:calc(8px + env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) 8px max(8px, env(safe-area-inset-left)) !important}.glass-shell-title{gap:4px !important}.glass-shell-title>div:last-child>div:first-child{font-size:15px !important;letter-spacing:0 !important}.glass-shell-title>div:last-child>div:last-child{display:none}.glass-shell-actions{gap:2px !important}} @media(max-width:350px){.glass-shell-theme{display:none !important}}`}</style>
    </div>
  );
};

export default GlassShell;
