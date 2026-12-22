import { useState, useEffect } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  Box, Drawer, List, ListItemButton, ListItemIcon, ListItemText,
  AppBar, Toolbar, Typography, Avatar, Chip, alpha, IconButton, Tooltip,
  Popover, Badge, useTheme, Menu, MenuItem, Breadcrumbs, Link,
} from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import MenuIcon from '@mui/icons-material/Menu';
import DashboardIcon from '@mui/icons-material/Dashboard';
import PeopleIcon from '@mui/icons-material/People';
import InventoryIcon from '@mui/icons-material/Inventory2';
import VerifiedIcon from '@mui/icons-material/VerifiedUser';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import MergeTypeIcon from '@mui/icons-material/MergeType';
import HistoryIcon from '@mui/icons-material/History';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import WorkspacePremiumIcon from '@mui/icons-material/WorkspacePremium';
import NotificationsIcon from '@mui/icons-material/Notifications';
import CircleIcon from '@mui/icons-material/Circle';
import LightModeIcon from '@mui/icons-material/LightMode';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import MoveToInboxIcon from '@mui/icons-material/MoveToInbox';
import FactCheckIcon from '@mui/icons-material/FactCheck';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { adminApi, inboxApi, type InboxItem } from '../api/client';
import { useToast } from './common/Toast';
import { AnimatedNumber } from '../theme/motion';
import { m } from 'motion/react';
import { useThemeMode } from '../theme/ThemeContext';
import { useUser } from '../context/UserContext';
import { useBrand } from '../config/BrandContext';

const DRAWER_WIDTH = 260;
const DRAWER_COLLAPSED = 72;
const COLLAPSE_KEY = 'mdm.sidebarCollapsed';

type NavItem = { label: string; icon: JSX.Element; path: string; editorOnly: boolean; countKey?: 'approvals' | 'intake' | 'matches' | 'workflows' };
// Same pages as before, grouped the way the stewards work (null title = no header)
const NAV_SECTIONS: { title: string | null; items: NavItem[] }[] = [
  { title: null, items: [{ label: 'Dashboard', icon: <DashboardIcon />, path: '/', editorOnly: false }] },
  { title: 'Governance', items: [
    { label: 'Account Intake', icon: <MoveToInboxIcon />, path: '/intake', editorOnly: false, countKey: 'intake' },
    { label: 'Change Approvals', icon: <FactCheckIcon />, path: '/approvals', editorOnly: false, countKey: 'approvals' },
  ] },
  { title: 'Master data', items: [
    { label: 'Accounts', icon: <PeopleIcon />, path: '/customers', editorOnly: false },
    { label: 'Portfolio', icon: <InventoryIcon />, path: '/products', editorOnly: false },
    { label: 'Golden Records', icon: <WorkspacePremiumIcon />, path: '/golden', editorOnly: false },
  ] },
  { title: 'Operations', items: [
    { label: 'Data Quality', icon: <VerifiedIcon />, path: '/data-quality', editorOnly: false },
    { label: 'Match & Merge', icon: <MergeTypeIcon />, path: '/match-merge', editorOnly: true, countKey: 'matches' },
    { label: 'Workflows', icon: <AccountTreeIcon />, path: '/workflows', editorOnly: false, countKey: 'workflows' },
    { label: 'Audit Trail', icon: <HistoryIcon />, path: '/audit', editorOnly: false },
  ] },
  { title: 'Intelligence', items: [
    { label: 'Cortex Analyst', icon: <AutoAwesomeIcon />, path: '/analyst', editorOnly: false },
  ] },
];
const PAGE_TITLES: Record<string, [string | null, string]> = Object.fromEntries(
  NAV_SECTIONS.flatMap(s => s.items.map(i => [i.path, [s.title, i.label] as [string | null, string]])).concat([['/hierarchy', ['Master data', 'Hierarchy']]]),
);

const typeColors: Record<string, string> = { workflow: '#FFA726', dq: '#EF5350', system: '#9AC31C', approval: '#FFA726', intake: '#29B6F6', merge: '#9AC31C' };

function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export default function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useTheme();
  const { isDark, toggleMode } = useThemeMode();
  const { currentUser, users, switchUser, canEdit } = useUser();
  const brand = useBrand();
  const toast = useToast();
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSE_KEY) === '1');
  const toggleCollapsed = () => setCollapsed(c => { localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1'); return !c; });
  const width = collapsed ? DRAWER_COLLAPSED : DRAWER_WIDTH;
  const crumb = PAGE_TITLES[location.pathname];
  const [notifAnchor, setNotifAnchor] = useState<HTMLElement | null>(null);
  const [userMenuAnchor, setUserMenuAnchor] = useState<HTMLElement | null>(null);
  const [resetting, setResetting] = useState(false);
  const resetDemo = async () => {
    setUserMenuAnchor(null);
    if (!window.confirm('Reset the demo data? Every account, decision, merge and workflow created since the last reset will be removed.')) return;
    setResetting(true);
    try { await adminApi.resetDemo(); window.location.reload(); }
    catch (e) { toast(`Reset failed: ${(e as Error).message}`, { severity: 'error' }); setResetting(false); }
  };

  // Live work counts and recent items, refreshed on navigation and every 20 s
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [seenAt, setSeenAt] = useState<number>(() => Number(sessionStorage.getItem('mdm.notifSeenAt') || 0));
  const [liveItems, setLiveItems] = useState<InboxItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => inboxApi.get().then(r => { if (alive) { setCounts(r.counts); setLiveItems(r.items); } }).catch(() => {});
    load();
    const t = window.setInterval(load, 20000);
    return () => { alive = false; window.clearInterval(t); };
  }, [location.pathname]);

  // Notifications: live items from the API; the static config list is the fallback
  const [notifications, setNotifications] = useState<Array<{ id: number; text: string; type: string; time: string; path: string; read: boolean }>>([]);
  useEffect(() => {
    if (liveItems && liveItems.length) {
      setNotifications(liveItems.map((n, i) => ({ id: i + 1, text: n.text, type: n.type, time: timeAgo(n.at), path: n.path, read: new Date(n.at).getTime() <= seenAt })));
    } else if (brand.notifications?.length) {
      setNotifications(brand.notifications.map((n, i) => ({ ...n, id: i + 1, read: i >= 3 })));
    }
  }, [brand.notifications, liveItems, seenAt]);

  const p = brand.palette;
  const accent = isDark ? p.secondary : p.primary;

  const unreadCount = notifications.filter(n => !n.read).length;
  const markAllRead = () => {
    const now = Date.now();
    sessionStorage.setItem('mdm.notifSeenAt', String(now));
    setSeenAt(now);
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
  };
  const handleNotifClick = (notif: typeof notifications[0]) => {
    setNotifications(prev => prev.map(n => n.id === notif.id ? { ...n, read: true } : n));
    setNotifAnchor(null);
    navigate(notif.path);
  };

  const fg = theme.palette.text.primary;
  const fgMuted = theme.palette.text.secondary;
  const borderAlpha = isDark ? alpha('#fff', 0.06) : alpha(p.primary, 0.08);

  const sidebarGradient = isDark
    ? (brand.darkBackground?.sidebarGradient || `linear-gradient(180deg, ${brand.darkBackground?.paper || '#12133A'} 0%, ${brand.darkBackground?.default || '#0C0D1F'} 100%)`)
    : (brand.lightBackground?.sidebarGradient || `linear-gradient(180deg, ${p.primary} 0%, ${p.primaryDark} 100%)`);

  const logoUrl = brand.logo?.startsWith('http') ? brand.logo : `/logos/${brand.logo}`;

  return (
    <Box sx={{ display: 'flex', height: '100vh' }}>
      <Drawer
        variant="permanent"
        sx={{
          width,
          transition: 'width 0.2s',
          '& .MuiDrawer-paper': {
            width,
            transition: 'width 0.2s',
            overflowX: 'hidden',
            boxSizing: 'border-box',
            background: sidebarGradient,
            borderRight: `1px solid ${borderAlpha}`,
          },
        }}
      >
        {/* Decorative watermark: slow-spinning snowflake behind the menu */}
        {!collapsed && (
          <Box component="img" src="/logos/snowflake.png" alt="" aria-hidden
            sx={{
              position: 'absolute', width: 260, right: -80, bottom: 70, opacity: 0.06, pointerEvents: 'none', zIndex: 0,
              animation: 'mdm-spin 60s linear infinite',
              '@keyframes mdm-spin': { from: { transform: 'rotate(0deg)' }, to: { transform: 'rotate(360deg)' } },
              '@media (prefers-reduced-motion: reduce)': { animation: 'none' },
            }} />
        )}
        <Box sx={{ p: 2, display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'space-between', minHeight: 64 }}>
          {!collapsed && <Box component="img" src={logoUrl} alt={brand.name} sx={{ height: 28, ml: 0.5, filter: 'brightness(0) invert(1)' }} />}
          <Tooltip title={collapsed ? 'Expand menu' : 'Collapse menu'} placement="right">
            <IconButton size="small" onClick={toggleCollapsed} sx={{ color: alpha('#fff', 0.6) }}>
              {collapsed ? <MenuIcon fontSize="small" /> : <ChevronLeftIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
        </Box>

        <List sx={{ px: 1.5, mt: 0.5, flex: 1, overflowY: 'auto', overflowX: 'hidden', position: 'relative', zIndex: 1 }}>
          {NAV_SECTIONS.map((section, si) => {
            const items = section.items.filter(item => !item.editorOnly || canEdit);
            if (!items.length) return null;
            return (
              <Box key={si}>
                {section.title && collapsed && <Box sx={{ borderTop: `1px solid ${alpha('#fff', 0.06)}`, mx: 1, my: 1 }} />}
                {section.title && !collapsed && (
                  <Typography variant="overline" sx={{ display: 'block', px: 1.5, pt: 2, pb: 0.5, fontSize: '0.6rem', fontWeight: 700, letterSpacing: '0.12em', color: alpha('#fff', 0.35) }}>
                    {section.title}
                  </Typography>
                )}
                {items.map((item) => {
                  const active = location.pathname === item.path;
                  const count = item.countKey ? counts[item.countKey] ?? 0 : 0;
                  return (
                    <Tooltip key={item.path} title={collapsed ? `${item.label}${count ? ` (${count})` : ''}` : ''} placement="right">
                      <ListItemButton
                        onClick={() => navigate(item.path)}
                        sx={{
                          borderRadius: 2, mb: 0.3, py: 0.6,
                          justifyContent: collapsed ? 'center' : 'flex-start',
                          color: active ? p.secondary : alpha('#fff', 0.6),
                          bgcolor: active ? alpha(p.secondary, 0.12) : 'transparent',
                          '&:hover': { bgcolor: alpha(p.secondary, 0.06) },
                        }}
                      >
                        <ListItemIcon sx={{ minWidth: collapsed ? 0 : 36, color: 'inherit' }}>
                          {collapsed && count > 0
                            ? <Badge variant="dot" sx={{ '& .MuiBadge-dot': { bgcolor: p.secondary } }}>{item.icon}</Badge>
                            : item.icon}
                        </ListItemIcon>
                        {!collapsed && <ListItemText primary={item.label} primaryTypographyProps={{ fontSize: '0.84rem', fontWeight: active ? 600 : 400 }} />}
                        {!collapsed && count > 0 && (
                          <Box component="span" sx={{
                            minWidth: 22, height: 20, px: 0.75, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                            fontSize: '0.7rem', fontWeight: 700, bgcolor: alpha(p.secondary, active ? 0.3 : 0.18), color: p.secondary,
                          }}>
                            <AnimatedNumber value={count} />
                          </Box>
                        )}
                      </ListItemButton>
                    </Tooltip>
                  );
                })}
              </Box>
            );
          })}
        </List>

        <Box sx={{ p: collapsed ? 1.5 : 2.5, borderTop: `1px solid ${alpha('#fff', 0.06)}`, position: 'relative', zIndex: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'flex-start', gap: 1.5, cursor: 'pointer' }} onClick={(e) => setUserMenuAnchor(e.currentTarget)}>
            <Avatar sx={{ width: 36, height: 36, bgcolor: isDark ? p.primary : p.secondary, fontSize: '0.85rem' }}>{currentUser ? currentUser.display_name.replace(/\(.*\)/, '').trim().split(' ').map(w => w[0]).join('').slice(0, 2) : 'U'}</Avatar>
            <Box sx={{ flex: 1, minWidth: 0, display: collapsed ? 'none' : 'block' }}>
              <Typography variant="body2" sx={{ color: '#fff', fontWeight: 500, fontSize: '0.8rem' }}>{currentUser?.display_name || 'Loading...'}</Typography>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Chip label={currentUser?.role || ''} size="small" sx={{ fontSize: '0.6rem', height: 16, bgcolor: currentUser?.role === 'ADMIN' ? alpha('#EF5350', 0.2) : currentUser?.role === 'STEWARD' ? alpha('#FFA726', 0.2) : alpha('#78909C', 0.2), color: currentUser?.role === 'ADMIN' ? '#EF5350' : currentUser?.role === 'STEWARD' ? '#FFA726' : '#78909C' }} />
                {currentUser?.country_scope && <Typography variant="caption" sx={{ color: alpha('#fff', 0.4), fontSize: '0.6rem' }}>{currentUser.country_scope.join(', ')}</Typography>}
              </Box>
            </Box>
          </Box>
          <Menu anchorEl={userMenuAnchor} open={!!userMenuAnchor} onClose={() => setUserMenuAnchor(null)} anchorOrigin={{ vertical: 'top', horizontal: 'right' }} transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
            <Box sx={{ px: 2, py: 1, borderBottom: `1px solid ${theme.palette.divider}` }}>
              <Typography variant="caption" sx={{ color: fgMuted }}>Switch User (RBAC Demo)</Typography>
            </Box>
            {users.map(u => (
              <MenuItem key={u.email} selected={u.email === currentUser?.email} onClick={() => { switchUser(u.email); setUserMenuAnchor(null); }} sx={{ py: 1 }}>
                <Box>
                  <Typography variant="body2" sx={{ fontWeight: 500 }}>{u.display_name}</Typography>
                  <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                    <Chip label={u.role} size="small" sx={{ fontSize: '0.55rem', height: 14 }} />
                    <Typography variant="caption" sx={{ color: fgMuted, fontSize: '0.65rem' }}>{u.country_scope ? u.country_scope.join(', ') : 'All countries'}</Typography>
                  </Box>
                </Box>
              </MenuItem>
            ))}
            {currentUser?.role === 'ADMIN' && (
              <MenuItem onClick={resetDemo} disabled={resetting} sx={{ py: 1, borderTop: `1px solid ${theme.palette.divider}`, color: '#EF5350' }}>
                <RestartAltIcon fontSize="small" sx={{ mr: 1 }} />
                <Typography variant="body2" sx={{ fontWeight: 500 }}>{resetting ? 'Resetting…' : 'Reset demo data'}</Typography>
              </MenuItem>
            )}
          </Menu>
        </Box>
      </Drawer>

      <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0, overflow: 'hidden' }}>
        <AppBar
          position="sticky"
          elevation={0}
          sx={{
            bgcolor: alpha(theme.palette.background.default, 0.85),
            backdropFilter: 'blur(20px)',
            borderBottom: `1px solid ${borderAlpha}`,
          }}
        >
          <Toolbar sx={{ gap: 1.5 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              {crumb && location.pathname !== '/' && (
                <Breadcrumbs separator="›" sx={{ fontSize: '0.85rem' }}>
                  <Link component="button" underline="hover" color="inherit" onClick={() => navigate('/')} sx={{ fontSize: 'inherit' }}>Dashboard</Link>
                  {crumb[0] && <Typography sx={{ fontSize: 'inherit', color: fgMuted }}>{crumb[0]}</Typography>}
                  <Typography sx={{ fontSize: 'inherit', fontWeight: 600, color: theme.palette.text.primary }}>{crumb[1]}</Typography>
                </Breadcrumbs>
              )}
            </Box>
            <Tooltip title={isDark ? 'Switch to Light mode' : 'Switch to Dark mode'}>
              <IconButton size="small" onClick={toggleMode} sx={{ color: fgMuted }}>
                {isDark ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}
              </IconButton>
            </Tooltip>

            <Tooltip title="Notifications">
              <IconButton size="small" sx={{ color: fgMuted }} onClick={(e) => setNotifAnchor(e.currentTarget)}>
                <Badge badgeContent={unreadCount} color="error" sx={{ '& .MuiBadge-badge': { fontSize: '0.6rem', minWidth: 16, height: 16 } }}>
                  <NotificationsIcon fontSize="small" />
                </Badge>
              </IconButton>
            </Tooltip>
          </Toolbar>
        </AppBar>

        <Popover
          open={!!notifAnchor}
          anchorEl={notifAnchor}
          onClose={() => setNotifAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        >
          <Box sx={{ width: 380, maxHeight: 420 }}>
            <Box sx={{ px: 2, py: 1.5, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: `1px solid ${theme.palette.divider}` }}>
              <Typography variant="subtitle2">Notifications</Typography>
              {unreadCount > 0 && (
                <Typography variant="caption" sx={{ color: accent, cursor: 'pointer', '&:hover': { textDecoration: 'underline' } }} onClick={markAllRead}>
                  Mark all read
                </Typography>
              )}
            </Box>
            {notifications.map(n => (
              <Box
                key={n.id}
                onClick={() => handleNotifClick(n)}
                sx={{
                  px: 2, py: 1.5, cursor: 'pointer',
                  bgcolor: n.read ? 'transparent' : alpha(accent, 0.04),
                  borderBottom: `1px solid ${theme.palette.divider}`,
                  '&:hover': { bgcolor: alpha(fg, 0.04) },
                  display: 'flex', gap: 1.5, alignItems: 'flex-start',
                }}
              >
                <CircleIcon sx={{ fontSize: 8, mt: 0.8, color: n.read ? 'transparent' : typeColors[n.type] || '#78909C' }} />
                <Box sx={{ flex: 1 }}>
                  <Typography variant="body2" sx={{ fontSize: '0.8rem', fontWeight: n.read ? 400 : 500 }}>{n.text}</Typography>
                  <Box sx={{ display: 'flex', gap: 1, mt: 0.3 }}>
                    <Chip label={n.type} size="small" sx={{ fontSize: '0.6rem', height: 16, bgcolor: alpha(typeColors[n.type] || '#78909C', 0.15), color: typeColors[n.type] || '#78909C' }} />
                    <Typography variant="caption" sx={{ color: fgMuted }}>{n.time}</Typography>
                  </Box>
                </Box>
              </Box>
            ))}
          </Box>
        </Popover>

        <Box sx={{ flex: 1, p: 3, overflow: 'auto', minHeight: 0 }}>
          <Typography role="note" sx={{ mb: 2, p: 1.5, border: '1px solid', borderColor: 'warning.main', borderRadius: 1 }}>
            Demo only: synthetic data, selectable personas and simulated integrations. Not production authorisation.
          </Typography>
          <m.div key={location.pathname} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
            <Outlet />
          </m.div>
        </Box>
      </Box>
    </Box>
  );
}
