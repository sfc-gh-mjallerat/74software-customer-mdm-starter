import { useTheme, alpha } from '@mui/material/styles';
import { useBrand } from '../config/BrandContext';

export function useChartColors() {
  const theme = useTheme();
  const brand = useBrand();
  const isDark = theme.palette.mode === 'dark';
  const cardBg = isDark ? (brand.darkBackground?.card || '#191A4A') : '#FFFFFF';
  const primaryAlpha = isDark ? 'rgba(255,255,255,0.1)' : alpha(brand.palette.primary, 0.12);

  return {
    isDark,
    fg: theme.palette.text.primary,
    fgMuted: theme.palette.text.secondary,
    gridStroke: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
    axisStroke: isDark ? 'rgba(255,255,255,0.3)' : 'rgba(0,0,0,0.35)',
    tooltipBg: cardBg,
    tooltipBorder: primaryAlpha,
    tooltipStyle: {
      backgroundColor: cardBg,
      border: `1px solid ${primaryAlpha}`,
      borderRadius: 8,
      color: isDark ? '#fff' : '#1A1A2E',
    },
    cardBg,
    drawerBg: isDark ? (brand.darkBackground?.paper || '#12133A') : '#F8F8FC',
    divider: theme.palette.divider,
    chipBg: (color: string, opacity = 0.15) => alpha(color, opacity),
    alpha: (color: string, opacity: number) => alpha(color, opacity),
  };
}
