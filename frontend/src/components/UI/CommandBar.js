import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog } from '@mui/material';
import { SearchOutlined, ForumOutlined, TimerOutlined, AutoAwesomeOutlined, EventNoteOutlined, SettingsOutlined, HelpOutlineOutlined, PersonOutlined } from '@mui/icons-material';
import { useTranslation } from '../../i18n';
import { matchClients, parseCommand } from './commandParse';
import matterService from '../../services/matterService';

const QUICK = {
  client: { path: '/messages', tKey: 'nav.messages', icon: <ForumOutlined sx={{ fontSize: 22 }} /> },
  lawyer: { path: '/lawyer/matters', tKey: 'nav.matters', icon: <TimerOutlined sx={{ fontSize: 22 }} /> },
};

/**
 * Командная строка вместо нижней панели: одна строка «спросить или перейти» и одно быстрое действие.
 * На компьютере открывается по Ctrl/⌘K. Юрист может написать «срок Каримовой на 9 января».
 */
const CommandBar = ({ role, navItems, activeKey, open, onOpen, onClose, bar }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState(0);

  useEffect(() => {
    const onKey = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); onOpen(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpen]);
  useEffect(() => { if (open) { setQuery(''); setPicked(0); } }, [open]);
  // Клиенты нужны для «отчёт Каримова»: берём, когда юрист открыл строку, а не при каждой загрузке страницы
  const [clients, setClients] = useState([]);
  useEffect(() => { if (open && role === 'lawyer') matterService.clientsOverview().then((r) => setClients(Array.isArray(r) ? r : [])).catch(() => {}); }, [open, role]);

  const rows = useMemo(() => {
    const text = query.trim();
    const places = [
      ...navItems.map((n) => ({ id: n.key, label: t(n.tKey), icon: n.icon, run: () => navigate(n.key), current: n.key === activeKey })),
      { id: '/settings', label: t('nav.settings'), icon: <SettingsOutlined sx={{ fontSize: 20 }} />, run: () => navigate('/settings') },
      ...(role === 'admin' ? [] : [{ id: '/help', label: t('nav.support'), icon: <HelpOutlineOutlined sx={{ fontSize: 20 }} />, run: () => navigate('/help') }]),
    ].filter((p) => !text || p.label.toLowerCase().includes(text.toLowerCase()));
    const deadline = role === 'lawyer' && parseCommand(text);
    const { named, found } = role === 'lawyer' && !deadline ? matchClients(text, clients) : { found: [] };
    const reports = found.map((c) => ({ id: `client-${c.id}`, label: t('cmd.report', { name: c.name }), icon: <PersonOutlined sx={{ fontSize: 20 }} />, run: () => navigate(`/lawyer/clients/${c.id}`) }));
    return [
      ...(named ? reports : []),
      ...(deadline ? [{ id: 'deadline', label: t('cmd.setDeadline', { title: deadline.title, day: deadline.day.split('-').reverse().join('.') }), icon: <EventNoteOutlined sx={{ fontSize: 20 }} />, run: () => navigate('/lawyer/deadlines', { state: { prefill: deadline } }) }] : []),
      ...places,
      ...(named ? [] : reports),
      ...(role === 'client' && text ? [{ id: 'ask', label: t('cmd.ask', { text }), icon: <AutoAwesomeOutlined sx={{ fontSize: 20 }} />, run: () => navigate('/ai-chat', { state: { autoSend: text } }) }] : []),
    ];
  }, [query, navItems, activeKey, role, t, navigate, clients]);

  const run = (row) => { if (!row) return; onClose(); row.run(); };
  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setPicked((i) => Math.min(i + 1, rows.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setPicked((i) => Math.max(i - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); run(rows[Math.min(picked, rows.length - 1)]); }
  };
  const quick = QUICK[role];
  const hint = t(role === 'lawyer' ? 'cmd.hintLawyer' : 'cmd.hintClient');

  return (<>
    {bar && quick && (
      <nav className="cmdbar" aria-label={t('nav.mobileNavigation')} data-testid="mobile-bottom-nav">
        <button type="button" className="cmdbar-pill" onClick={onOpen} aria-haspopup="dialog">
          <SearchOutlined sx={{ fontSize: 20 }} /><span>{hint}</span>
        </button>
        <button type="button" className="cmdbar-quick" onClick={() => navigate(quick.path)} aria-label={t(quick.tKey)} aria-current={activeKey === quick.path ? 'page' : undefined}>
          {quick.icon}
        </button>
      </nav>
    )}
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-label={t('cmd.title')}
      sx={{ '& .MuiDialog-container': { alignItems: 'flex-start' } }}
      PaperProps={{ className: 'cmd-paper' }}>
      <div className="cmd-input">
        <SearchOutlined sx={{ fontSize: 20 }} />
        <input autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setPicked(0); }} onKeyDown={onKeyDown}
          placeholder={hint} aria-label={t('cmd.title')} role="combobox" aria-expanded="true" aria-controls="cmd-list"
          aria-activedescendant={rows[picked] ? `cmd-${rows[picked].id}` : undefined} />
      </div>
      <div id="cmd-list" role="listbox" className="cmd-list" aria-label={t('cmd.title')}>
        {rows.map((row, i) => (
          <button type="button" role="option" id={`cmd-${row.id}`} key={row.id} aria-selected={i === picked}
            className={`cmd-row${i === picked ? ' picked' : ''}`} onMouseEnter={() => setPicked(i)} onClick={() => run(row)}>
            {row.icon}<span>{row.label}</span>{row.current && <i>{t('cmd.here')}</i>}
          </button>
        ))}
        {!rows.length && <p className="cmd-empty">{t('cmd.empty')}</p>}
      </div>
      {role === 'lawyer' && <p className="cmd-foot">{t('cmd.example')}</p>}
    </Dialog>
  </>);
};

export default CommandBar;
