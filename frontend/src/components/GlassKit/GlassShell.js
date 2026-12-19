import React, { useState, useEffect, useCallback } from 'react';
import Icon from '../UI/Icon';
import { useNavigate, useLocation } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { Drawer, useMediaQuery } from '@mui/material';
import {
  GridViewOutlined,
  GavelOutlined,
  CalendarMonthOutlined,
  DescriptionOutlined,
  WorkOutlineOutlined,
  ReceiptLongOutlined,
  InsightsOutlined,
  ForumOutlined,
  SettingsOutlined,
  HelpOutlineOutlined,
  LogoutOutlined,




  AccountBalanceWalletOutlined,
  EventNoteOutlined, CalculateOutlined, DifferenceOutlined, EditNoteOutlined,
  FolderSharedOutlined,
  TimerOutlined,
  AutoAwesomeOutlined,
  PeopleAltOutlined,
  StarBorderOutlined,
} from '@mui/icons-material';
import { logout } from '../../store/slices/authSlice';
import { useTranslation } from '../../i18n';
import LanguageSwitcher from '../LanguageSwitcher';
import NotificationCenter from '../UI/NotificationCenter';
import MobileBottomNav from '../UI/MobileBottomNav';
import CommandBar from '../UI/CommandBar';
import clientService from '../../services/clientService';
import { readStage, markStage, stageOf } from '../../utils/clientStage';
import SupportFAB from '../UI/SupportFAB';
import Logo from '../Brand/Logo';
import RunningTimer from '../Matters/RunningTimer';

/** Nav config per role. key = route, matched against location for active state. */
export const NAV = {
  // after: пункт появляется, когда он нужен — 'case' с первым досье, 'lawyer' с первой записью к юристу (utils/clientStage)
  client: [
    { key: '/dashboard', tKey: 'nav.overview', icon: <GridViewOutlined sx={{ fontSize: 20 }} /> },
    { key: '/ai-chat', tKey: 'nav.aiChat', icon: <AutoAwesomeOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyers', tKey: 'nav.findLawyer', icon: <GavelOutlined sx={{ fontSize: 20 }} /> },
    { key: '/calc', tKey: 'nav.groupTools', icon: <CalculateOutlined sx={{ fontSize: 20 }} /> },
    { key: '/cases', after: 'case', group: 'nav.groupCase', tKey: 'nav.cases', icon: <FolderSharedOutlined sx={{ fontSize: 20 }} /> },
    { key: '/documents', tKey: 'nav.documents', icon: <DescriptionOutlined sx={{ fontSize: 20 }} /> },
    { key: '/payments', after: 'lawyer', tKey: 'nav.payments', icon: <ReceiptLongOutlined sx={{ fontSize: 20 }} /> },
    { key: '/consultations', after: 'lawyer', group: 'nav.groupLawyer', tKey: 'nav.consultations', icon: <CalendarMonthOutlined sx={{ fontSize: 20 }} /> },
    { key: '/messages', after: 'lawyer', tKey: 'nav.messages', icon: <ForumOutlined sx={{ fontSize: 20 }} /> },
  ],
  lawyer: [
    { key: '/lawyer/dashboard', group: 'nav.groupWork', tKey: 'nav.dashboard', icon: <GridViewOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/ai', tKey: 'nav.aiChat', icon: <AutoAwesomeOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/consultations', tKey: 'nav.consultations', icon: <ForumOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/matters', tKey: 'nav.matters', icon: <TimerOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/clients', tKey: 'nav.clients', icon: <PeopleAltOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/schedule', tKey: 'nav.schedule', icon: <CalendarMonthOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/deadlines', tKey: 'nav.deadlines', icon: <EventNoteOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/calc', tKey: 'nav.calc', icon: <CalculateOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/compare', tKey: 'nav.compare', icon: <DifferenceOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/templates', tKey: 'nav.templates', icon: <EditNoteOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/analytics', group: 'nav.groupResults', tKey: 'nav.analytics', icon: <InsightsOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/reviews', tKey: 'nav.reviews', icon: <StarBorderOutlined sx={{ fontSize: 20 }} /> },
    { key: '/lawyer/profile/edit', group: 'nav.groupAccount', tKey: 'nav.profile', icon: <WorkOutlineOutlined sx={{ fontSize: 20 }} /> },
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
  ],
};

// Кабинет юриста по умолчанию тёмный («пульт»); выбор человека важнее и запоминается.
// У юриста своя запись темы: старый выбор «светлая» из общего кабинета не должен прятать тёмный пульт
export const themeKey = () => (localStorage.getItem('role') === 'lawyer' ? 'theme-lawyer' : 'theme');
export const storedDark = () => (localStorage.getItem(themeKey()) || (themeKey() === 'theme' ? 'light' : 'dark')) === 'dark';
function useDarkMode() {
  const key = themeKey();
  const [dark, setDark] = useState(storedDark);
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem(key, dark ? 'dark' : 'light');
  }, [dark, key]);
  return [dark, () => setDark((d) => !d)];
}

// Активный пункт: ступень поверхности и полоска акцента слева, без заливки и тени.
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

// Что видно в меню: у клиента пункты с after скрыты, пока ступень не открыта; страница, на которой человек стоит, видна всегда
// У клиента пункт меню — раздел, а соседние страницы стоят вкладками внутри него: [путь, подпись, ступень клиента].
export const SUBTABS = {
  '/cases': [['/cases', 'nav.cases'], ['/deadlines', 'nav.deadlines', 'case']],
  '/lawyers': [['/lawyers', 'nav.findLawyer'], ['/my-lawyers', 'nav.myLawyers', 'lawyer']],
  '/calc': [['/calc', 'nav.calc'], ['/compare', 'nav.compare'], ['/draft', 'draft.title']],
};
export const sectionOf = (role, key) => (role === 'client' && Object.keys(SUBTABS).find((p) => SUBTABS[p].some(([k]) => k === key))) || key;
export const tabsFor = (role, stage = {}, pageKey) => {
  const tabs = role === 'client' ? (SUBTABS[sectionOf(role, pageKey)] || []).filter(([k, , after]) => !after || stage[after] || k === pageKey) : [];
  return tabs.length > 1 ? tabs : [];
};

// командная строка находит и страницы-вкладки, которых нет в меню
const CLIENT_CMD = [...NAV.client, ...Object.values(SUBTABS).flatMap((tabs) => tabs.slice(1).map(([key, tKey]) => ({ key, tKey })))];

export const menuFor = (role, stage = {}, activeKey) => {
  const items = NAV[role] || NAV.client;
  return role === 'client' ? items.filter((n) => !n.after || stage[n.after] || n.key === activeKey) : items;
};

/**
 * GlassShell — persistent sidebar + topbar chrome from the ClaudeDesign mockups.
 * Every migrated client page renders its content inside <GlassShell>.
 */
const GlassShell = ({ active, title, subtitle, role: roleProp = 'client', focus = false, children }) => {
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
  const profilePath = role === 'lawyer' ? '/lawyer/profile/edit' : role === 'admin' ? '/admin/dashboard' : '/profile';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const openCmd = useCallback(() => setCmdOpen(true), []);

  const navItems = NAV[role] || NAV.client;
  const plain = role !== 'admin'; // у клиента и юриста меню словами, без значков; у админа по-старому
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
    const here = navItems.find((n) => n.key === activeKey);
    if (here?.after) { markStage(user.id, { [here.after]: true }); return; } // человек уже здесь — значит, раздел ему нужен
    // Обзор отмечает ступени сам; с других страниц спрашиваем сервер, но не чаще раза в минуту
    if ((stage.case && stage.lawyer) || activeKey === '/dashboard' || Date.now() - Number(sessionStorage.getItem('client-stage-at')) < 60000) return;
    sessionStorage.setItem('client-stage-at', Date.now());
    clientService.dashboard.getDashboard().then((d) => markStage(user.id, stageOf(d))).catch(() => {});
  }, [role, user?.id, activeKey, navItems, stage.case, stage.lawyer]);
  const menuItems = menuFor(role, stage, activeKey);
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

  const go = (key) => { navigate(key); setDrawerOpen(false); };
  const handleLogout = () => { dispatch(logout()); navigate('/login'); };

  const sidebar = (
    <aside
      style={{
        zIndex: 3, width: wideNav ? 240 : '100%', flexShrink: 0,
        background: auroraBg,
        borderRight: `1px solid ${sideBorder}`, display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0,
        position: wideNav ? 'sticky' : 'relative', top: 0, left: 0,
        paddingTop: wideNav ? 'env(safe-area-inset-top)' : 0,
        paddingLeft: wideNav ? 'env(safe-area-inset-left)' : 0,
      }}
    >
      <div style={{ height: 64, flexShrink: 0, padding: '0 24px', borderBottom: `1px solid ${sideBorder}`, display: 'flex', alignItems: 'center' }}>
        <Logo height={30} tile={role === 'lawyer'} />
      </div>
      <nav aria-label={t('nav.mainNavigation')} style={{ flex: 1, minHeight: 0, padding: '12px 12px 16px', display: 'flex', flexDirection: 'column', gap: 4, overflowY: 'auto' }}>
        {menuItems.map((n) => {
          const isActive = activeKey === n.key;
          return (
            <React.Fragment key={n.key}>
            {n.group && <div style={groupLabelStyle}>{t(n.group)}</div>}
            <button
              onClick={() => go(n.key)}
              className={isActive ? 'nav-active' : undefined}
              style={navBtnStyle(isActive)}
              onMouseEnter={(e) => navHoverIn(e, isActive)}
              onMouseLeave={(e) => navHoverOut(e, isActive)}
              aria-current={isActive ? 'page' : undefined}
            >
              {!plain && <span style={{ display: 'flex', width: 20, height: 20 }}>{n.icon}</span>}
              <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t(n.tKey)}</span>
            </button>
            </React.Fragment>
          );
        })}
      </nav>
      <div style={{ padding: '12px', borderTop: `1px solid ${sideBorder}`, display: 'flex', flexDirection: 'column', gap: 4 }}>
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

  return (
    <div className="glass-shell" style={{ position: 'relative', display: 'flex', overflow: 'hidden', background: 'var(--shell-bg, var(--canvas))', '--mobile-bottom-nav-height': '64px' }}>
      {wideNav && sidebar}
      {!wideNav && (
        <Drawer
          id="glass-shell-navigation"
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          ModalProps={{ keepMounted: true }}
          PaperProps={{
            sx: {
              width: 'min(280px, 100vw)',
              boxSizing: 'border-box',
              pt: 'env(safe-area-inset-top)',
              pl: 'env(safe-area-inset-left)',
              pr: 'env(safe-area-inset-right)',
              pb: 'env(safe-area-inset-bottom)',
              bgcolor: 'var(--canvas)',
            },
          }}
        >
          {sidebar}
        </Drawer>
      )}

      {/* MAIN COLUMN */}
      <div className="glass-shell-sheet" style={{ position: 'relative', zIndex: 2, flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
        <header className="glass-shell-header"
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
              {subtitle && <div style={{ fontSize: 13, lineHeight: '18px', color: 'var(--text3)' }}>{subtitle}</div>}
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
            </button>
          </div>
        </header>

        {/* SCROLLABLE CONTENT */}
        <main className="screen" aria-label={title} style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch', padding: '28px 32px 48px' }}>
          {tabsFor(role, stage, pageKey).length > 0 && (
            <div className="console-tabs" role="tablist" style={{ maxWidth: 1180, margin: '0 auto 16px' }}>
              {tabsFor(role, stage, pageKey).map(([key, tKey]) => <button key={key} type="button" role="tab" className="console-tab" aria-selected={key === pageKey} onClick={() => go(key)}>{t(tKey)}{key === '/deadlines' && due > 0 && <i>{due}</i>}</button>)}
            </div>
          )}
          {children}
        </main>
      </div>

      {(isDesktop || role === 'admin') && <SupportFAB />}
      {role === 'admin' && <MobileBottomNav />}
      <CommandBar role={role} navItems={role === 'client' ? CLIENT_CMD : navItems} activeKey={pageKey} open={cmdOpen} onOpen={openCmd} onClose={() => setCmdOpen(false)} bar={role !== 'admin' && !/\/ai/.test(pageKey || '')} />

      {/* На мобиле оставляем место под фиксированную нижнюю панель (MobileBottomNav ~64px),
          чтобы последний ряд контента не уходил под неё. */}
      <style>{`@media (max-width: 1023px){ .screen { padding: 20px max(16px, env(safe-area-inset-right)) calc(var(--mobile-bottom-nav-height) + 24px + env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left)) !important; overflow-x:hidden; } } @media(max-width:480px){.glass-shell-header{gap:4px !important;padding:calc(8px + env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) 8px max(8px, env(safe-area-inset-left)) !important}.glass-shell-title{gap:4px !important}.glass-shell-title>div:last-child>div:first-child{font-size:15px !important;letter-spacing:0 !important}.glass-shell-title>div:last-child>div:last-child{display:none}.glass-shell-actions{gap:2px !important}} @media(max-width:350px){.glass-shell-theme{display:none !important}}`}</style>
    </div>
  );
};

export default GlassShell;
