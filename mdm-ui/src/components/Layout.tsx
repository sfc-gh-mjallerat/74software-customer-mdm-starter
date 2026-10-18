import { useState, useEffect } from 'react';
import { Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  Box, Drawer, List, ListItemButton, ListItemIcon, ListItemText,
  AppBar, Toolbar, Typography, Avatar, Chip, alpha, IconButton, Tooltip,
  Popover, Badge, useTheme, Menu, MenuItem,
} from '@mui/material';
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
import { adminApi } from '../api/client';
import { useThemeMode } from '../theme/ThemeContext';
import { useUser } from '../context/UserContext';
import { useBrand } from '../config/BrandContext';

const DRAWER_WIDTH = 260;

const NAV_ITEMS = [
  { label: 'Dashboard', icon: <DashboardIcon />, path: '/', editorOnly: false },
  { label: 'Account Intake', icon: <MoveToInboxIcon />, path: '/intake', editorOnly: false },
  { label: 'Change Approvals', icon: <FactCheckIcon />, path: '/approvals', editorOnly: false },
  { label: 'Accounts', icon: <PeopleIcon />, path: '/customers', editorOnly: false },
  { label: 'Portfolio', icon: <InventoryIcon />, path: '/products', editorOnly: false },
  { label: 'Data Quality', icon: <VerifiedIcon />, path: '/data-quality', editorOnly: false },
  { label: 'Workflows', icon: <AccountTreeIcon />, path: '/workflows', editorOnly: false },
  { label: 'Match & Merge', icon: <MergeTypeIcon />, path: '/match-merge', editorOnly: true },
  { label: 'Golden Records', icon: <WorkspacePremiumIcon />, path: '/golden', editorOnly: false },
  { label: 'Audit Trail', icon: <HistoryIcon />, path: '/audit', editorOnly: false },
  { label: 'Cortex Analyst', icon: <AutoAwesomeIcon />, path: '/analyst', editorOnly: false },
];

const typeColors: Record<string, string> = { workflow: '#FFA726', dq: '#EF5350', system: '#9AC31C' };

export default function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useTheme();
  const { isDark, toggleMode } = useThemeMode();
  const { currentUser, users, switchUser, canEdit } = useUser();
  const brand = useBrand();
  const [notifAnchor, setNotifAnchor] = useState<HTMLElement | null>(null);
  const [userMenuAnchor, setUserMenuAnchor] = useState<HTMLElement | null>(null);
  const [resetting, setResetting] = useState(false);
  const resetDemo = async () => {
    setUserMenuAnchor(null);
    if (!window.confirm('Reset the demo data? Every account, decision, merge and workflow created since the last reset will be removed.')) return;
    setResetting(true);
    try { await adminApi.resetDemo(); window.location.reload(); }
    catch (e) { window.alert(`Reset failed: ${(e as Error).message}`); setResetting(false); }
  };

  // Notifications from config (with local read state)
  const [notifications, setNotifications] = useState<Array<{ id: number; text: string; type: string; time: string; path: string; read: boolean }>>([]);
  useEffect(() => {
    if (brand.notifications?.length) {
      setNotifications(brand.notifications.map((n, i) => ({ ...n, id: i + 1, read: i >= 3 })));
    }
  }, [brand.notifications]);

  const p = brand.palette;
  const accent = isDark ? p.secondary : p.primary;

  const unreadCount = notifications.filter(n => !n.read).length;
  const markAllRead = () => setNotifications(prev => prev.map(n => ({ ...n, read: true })));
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
          width: DRAWER_WIDTH,
          '& .MuiDrawer-paper': {
            width: DRAWER_WIDTH,
            boxSizing: 'border-box',
            background: sidebarGradient,
            borderRight: `1px solid ${borderAlpha}`,
          },
        }}
      >
        <Box sx={{ p: 2.5, display: 'flex', alignItems: 'center', gap: 1.5 }}>
          <Box component="img" src={logoUrl} alt={brand.name} sx={{ height: 28, filter: 'brightness(0) invert(1)' }} />
        </Box>

        <List sx={{ px: 1.5, mt: 1 }}>
          {NAV_ITEMS.filter(item => !item.editorOnly || canEdit).map((item) => {
            const active = location.pathname === item.path;
            return (
              <ListItemButton
                key={item.path}
                onClick={() => navigate(item.path)}
                sx={{
                  borderRadius: 2, mb: 0.5,
                  color: active ? p.secondary : alpha('#fff', 0.6),
                  bgcolor: active ? alpha(p.secondary, 0.12) : 'transparent',
                  '&:hover': { bgcolor: alpha(p.secondary, 0.06) },
                }}
              >
                <ListItemIcon sx={{ minWidth: 40, color: 'inherit' }}>{item.icon}</ListItemIcon>
                <ListItemText primary={item.label} primaryTypographyProps={{ fontSize: '0.875rem', fontWeight: active ? 600 : 400 }} />
              </ListItemButton>
            );
          })}
        </List>

        <Box sx={{ mt: 'auto', p: 2.5, borderTop: `1px solid ${alpha('#fff', 0.06)}` }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'pointer' }} onClick={(e) => setUserMenuAnchor(e.currentTarget)}>
            <Avatar sx={{ width: 36, height: 36, bgcolor: isDark ? p.primary : p.secondary, fontSize: '0.85rem' }}>{currentUser ? currentUser.display_name.replace(/\(.*\)/, '').trim().split(' ').map(w => w[0]).join('').slice(0, 2) : 'U'}</Avatar>
            <Box sx={{ flex: 1, minWidth: 0 }}>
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
          <Toolbar sx={{ justifyContent: 'flex-end', gap: 1.5 }}>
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
          <Outlet />
        </Box>
      </Box>
    </Box>
  );
}
