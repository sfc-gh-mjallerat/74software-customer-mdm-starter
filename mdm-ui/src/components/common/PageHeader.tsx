import type { ReactNode } from 'react';
import { Box, Typography, alpha, useTheme } from '@mui/material';
import { m } from 'motion/react';
import { useBrand } from '../../config/BrandContext';

/** Page banner shared by every tab: brand gradient, icon tile, eyebrow, title, subtitle and actions. */
export default function PageHeader({ eyebrow, title, subtitle, icon, actions }: {
  eyebrow?: string; title: string; subtitle?: ReactNode; icon?: ReactNode; actions?: ReactNode;
}) {
  const theme = useTheme();
  const { palette: p } = useBrand();
  const isDark = theme.palette.mode === 'dark';
  return (
    <m.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }}>
      <Box sx={{
        position: 'relative', overflow: 'hidden', borderRadius: '22px', mb: 3, px: { xs: 2.5, md: 3.5 }, py: 2.5,
        background: isDark
          ? `linear-gradient(120deg, ${alpha(p.primary, 0.55)} 0%, ${alpha(p.primaryDark, 0.35)} 45%, ${alpha(theme.palette.background.paper, 0.6)} 100%)`
          : `linear-gradient(120deg, ${alpha(p.primary, 0.12)} 0%, ${alpha(p.secondary, 0.08)} 60%, #fff 100%)`,
        border: `1px solid ${isDark ? alpha('#fff', 0.08) : alpha(p.primary, 0.1)}`,
      }}>
        <Box sx={{ position: 'absolute', width: 320, height: 320, borderRadius: '50%', right: -90, top: -200, background: `radial-gradient(circle, ${alpha(p.secondary, isDark ? 0.35 : 0.2)} 0%, transparent 70%)`, pointerEvents: 'none' }} />
        <Box sx={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
          {icon && (
            <Box sx={{
              width: 48, height: 48, borderRadius: '14px', display: 'grid', placeItems: 'center', flexShrink: 0, color: '#fff',
              background: `linear-gradient(135deg, ${p.primary}, ${p.secondary})`, boxShadow: `0 8px 24px ${alpha(p.primary, 0.4)}`,
              '& svg': { fontSize: 26 },
            }}>{icon}</Box>
          )}
          <Box sx={{ flex: 1, minWidth: 240 }}>
            {eyebrow && <Typography sx={{ fontSize: '0.68rem', letterSpacing: '0.16em', fontWeight: 700, textTransform: 'uppercase', color: isDark ? alpha('#fff', 0.6) : p.primary, mb: 0.25 }}>{eyebrow}</Typography>}
            <Typography sx={{ fontSize: { xs: '1.6rem', md: '1.9rem' }, fontWeight: 800, letterSpacing: '-0.025em', lineHeight: 1.1, color: theme.palette.text.primary }}>{title}</Typography>
            {subtitle && <Typography component="div" variant="body2" sx={{ mt: 0.75, color: theme.palette.text.secondary, maxWidth: 900 }}>{subtitle}</Typography>}
          </Box>
          {actions && <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>{actions}</Box>}
        </Box>
      </Box>
    </m.div>
  );
}
