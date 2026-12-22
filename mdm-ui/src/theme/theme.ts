import { createTheme, alpha } from '@mui/material/styles';
import type { Components, Theme } from '@mui/material/styles';
import type {} from '@mui/x-data-grid/themeAugmentation';
import type { BrandPalette } from '../config/BrandContext';

/* ── Modern component styling shared by both modes: tables, tabs, buttons, dialogs, fields ── */
function modernComponents(p: BrandPalette, dark: boolean, cardBg: string): Components<Omit<Theme, 'components'>> {
  const line = dark ? alpha('#FFFFFF', 0.07) : alpha(p.primary, 0.08);
  const accent = dark ? p.secondary : p.primary;
  return {
    MuiButton: {
      styleOverrides: {
        root: { textTransform: 'none' as const, fontWeight: 600, borderRadius: 12, paddingInline: 16 },
        containedPrimary: {
          background: `linear-gradient(135deg, ${dark ? p.secondary : p.primary} 0%, ${dark ? p.secondaryDark : p.primaryLight} 100%)`,
          boxShadow: `0 6px 18px ${alpha(accent, 0.35)}`,
          '&:hover': { boxShadow: `0 8px 24px ${alpha(accent, 0.5)}` },
        },
        outlined: { borderColor: alpha(accent, 0.4) },
      },
    },
    MuiChip: { styleOverrides: { root: { fontWeight: 600, borderRadius: 10 } } },
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: 44 },
        indicator: { height: 3, borderRadius: 3, background: `linear-gradient(90deg, ${p.primary}, ${p.secondary})` },
      },
    },
    MuiTab: { styleOverrides: { root: { textTransform: 'none' as const, fontWeight: 600, minHeight: 44, fontSize: '0.875rem' } } },
    MuiDialog: {
      styleOverrides: {
        paper: { borderRadius: 20, backgroundImage: 'none', backgroundColor: cardBg, border: `1px solid ${line}`, boxShadow: `0 24px 80px ${alpha('#000', dark ? 0.6 : 0.18)}` },
      },
    },
    MuiDialogTitle: { styleOverrides: { root: { fontWeight: 800, letterSpacing: '-0.01em' } } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: { borderRadius: 12, '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: accent } },
      },
    },
    MuiTableHead: {
      styleOverrides: {
        root: { '& .MuiTableCell-head': { fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: dark ? alpha('#fff', 0.55) : alpha(p.primaryDark, 0.7), backgroundColor: dark ? alpha('#fff', 0.03) : alpha(p.primary, 0.03) } },
      },
    },
    MuiTableCell: { styleOverrides: { root: { borderColor: line } } },
    MuiTableRow: { styleOverrides: { root: { transition: 'background 0.15s', '&.MuiTableRow-hover:hover': { backgroundColor: alpha(accent, 0.05) } } } },
    MuiLinearProgress: { styleOverrides: { root: { borderRadius: 6 }, bar: { borderRadius: 6 } } },
    MuiDataGrid: {
      styleOverrides: {
        root: {
          border: `1px solid ${line}`, borderRadius: 16, backgroundColor: cardBg,
          '--DataGrid-containerBackground': dark ? alpha('#fff', 0.03) : alpha(p.primary, 0.03),
          '--DataGrid-rowBorderColor': line,
        },
        columnHeaders: { borderBottom: `1px solid ${line}` },
        columnHeaderTitle: { fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: dark ? alpha('#fff', 0.6) : alpha(p.primaryDark, 0.75) },
        row: { transition: 'background 0.15s', '&:hover': { backgroundColor: alpha(accent, 0.05) }, '&.Mui-selected': { backgroundColor: alpha(accent, 0.1) } },
        cell: { '&:focus, &:focus-within': { outline: 'none' } },
        footerContainer: { borderTop: `1px solid ${line}` },
      },
    },
  };
}

/* ── Shared hourglass card styling ── */
const hourglassCard = {
  backgroundImage: 'none',
  backdropFilter: 'blur(20px)',
  borderRadius: 16,
  transition: 'transform 0.2s ease, box-shadow 0.2s ease',
  '&:hover': {
    transform: 'translateY(-2px)',
  },
};

/* ── Default brand palette ── used before config loads ── */
const DEFAULT_PALETTE: BrandPalette = {
  primary: '#2D2E87',
  primaryLight: '#4A4BBF',
  primaryDark: '#1E1F5C',
  secondary: '#9AC31C',
  secondaryLight: '#B2D64E',
  secondaryDark: '#7AA016',
  accent: '#2D5EB5',
};

const DEFAULT_DARK_BG = { default: '#0C0D1F', paper: '#12133A', card: '#191A4A', sidebarGradient: '' };

export interface ThemeBgConfig {
  darkBackground?: { default: string; paper: string; card: string; sidebarGradient: string };
  lightBackground?: { sidebarGradient: string };
}

// Re-export palette values for backward compat (Layout.tsx, etc. import these)
// These are the static defaults; components should prefer useBrand().palette when available.
export const BRAND_PRIMARY   = DEFAULT_PALETTE.primary;
export const BRAND_SECONDARY = DEFAULT_PALETTE.secondary;
export const BRAND_ACCENT    = DEFAULT_PALETTE.accent;

// Legacy aliases
export const BRAND_INDIGO = BRAND_PRIMARY;
export const BRAND_GREEN  = BRAND_SECONDARY;
export const BRAND_BLUE   = BRAND_ACCENT;

export const BG_DARK  = DEFAULT_DARK_BG.default;
export const BG_PAPER = DEFAULT_DARK_BG.paper;
export const BG_CARD  = DEFAULT_DARK_BG.card;

export function createDarkTheme(p: BrandPalette = DEFAULT_PALETTE, bg: ThemeBgConfig = {}) {
  const dbg = bg.darkBackground || DEFAULT_DARK_BG;
  return createTheme({
    palette: {
      mode: 'dark',
      primary:    { main: p.secondary, light: p.secondaryLight, dark: p.secondaryDark },
      secondary:  { main: p.accent },
      background: { default: dbg.default, paper: dbg.paper },
      success:    { main: '#66BB6A' },
      warning:    { main: '#FFA726' },
      error:      { main: '#EF5350' },
      info:       { main: p.primary },
      divider: alpha('#FFFFFF', 0.08),
    },
    typography: {
      fontFamily: '"Inter", "Roboto", "Helvetica Neue", "Arial", sans-serif',
      h4:        { fontWeight: 700, letterSpacing: '-0.02em' },
      h5:        { fontWeight: 600, letterSpacing: '-0.01em' },
      h6:        { fontWeight: 600 },
      subtitle1: { fontWeight: 500, color: alpha('#FFFFFF', 0.7) },
      body2:     { color: alpha('#FFFFFF', 0.6) },
    },
    shape: { borderRadius: 16 },
    components: {
      ...modernComponents(p, true, dbg.card),
      MuiCard: {
        styleOverrides: {
          root: {
            ...hourglassCard,
            backgroundColor: dbg.card,
            backgroundImage: `linear-gradient(180deg, ${alpha('#FFFFFF', 0.025)} 0%, transparent 100%)`,
            borderRadius: 20,
            // Cards placed directly in a grid cell fill it, so cards in a row share width and height
            '.MuiGrid2-root > &': { height: '100%', width: '100%' },
            border: `1px solid ${alpha('#FFFFFF', 0.07)}`,
            '&:hover': {
              ...hourglassCard['&:hover'],
              boxShadow: `0 8px 32px ${alpha(p.primary, 0.3)}`,
            },
          },
        },
      },
    },
  });
}

export function createLightTheme(p: BrandPalette = DEFAULT_PALETTE) {
  const BG_LIGHT       = '#F4F5F9';
  const BG_LIGHT_PAPER = '#FFFFFF';
  const BG_LIGHT_CARD  = '#FFFFFF';

  return createTheme({
    palette: {
      mode: 'light',
      primary:    { main: p.primary, light: p.primaryLight, dark: p.primaryDark },
      secondary:  { main: p.accent },
      background: { default: BG_LIGHT, paper: BG_LIGHT_PAPER },
      success:    { main: '#4CAF50' },
      warning:    { main: '#F57C00' },
      error:      { main: '#D32F2F' },
      info:       { main: p.accent },
      divider: alpha('#000000', 0.08),
      text: {
        primary: '#1A1A2E',
        secondary: '#555577',
      },
    },
    typography: {
      fontFamily: '"Inter", "Roboto", "Helvetica Neue", "Arial", sans-serif',
      h4:        { fontWeight: 700, letterSpacing: '-0.02em', color: '#1A1A2E' },
      h5:        { fontWeight: 600, letterSpacing: '-0.01em' },
      h6:        { fontWeight: 600 },
      subtitle1: { fontWeight: 500, color: '#555577' },
      body2:     { color: '#666688' },
    },
    shape: { borderRadius: 16 },
    components: {
      ...modernComponents(p, false, BG_LIGHT_CARD),
      MuiCard: {
        styleOverrides: {
          root: {
            ...hourglassCard,
            backgroundColor: BG_LIGHT_CARD,
            borderRadius: 20,
            // Cards placed directly in a grid cell fill it, so cards in a row share width and height
            '.MuiGrid2-root > &': { height: '100%', width: '100%' },
            border: `1px solid ${alpha(p.primary, 0.08)}`,
            boxShadow: `0 2px 12px ${alpha(p.primary, 0.06)}`,
            '&:hover': {
              ...hourglassCard['&:hover'],
              boxShadow: `0 8px 32px ${alpha(p.primary, 0.12)}`,
            },
          },
        },
      },
    },
  });
}

// Static defaults for backward compat (used before config loads)
export const darkTheme = createDarkTheme();
export const lightTheme = createLightTheme();

export default darkTheme;
