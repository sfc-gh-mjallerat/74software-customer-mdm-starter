import { Card, CardContent, Typography, Box, alpha, useTheme } from '@mui/material';
import type { ReactNode } from 'react';
import { AnimatedNumber } from '../theme/motion';

// "1,234", "85%", "€12.5k" -> counts up on load; anything else renders as-is
function KpiValue({ value }: { value: string | number }) {
  const m = String(value).match(/^([^\d-]*)(-?[\d,]*\.?\d+)(.*)$/);
  if (!m) return <>{value}</>;
  const [, prefix, num, suffix] = m;
  const n = parseFloat(num.replace(/,/g, ''));
  if (isNaN(n)) return <>{value}</>;
  const decimals = num.includes('.') ? num.split('.')[1].length : 0;
  const grouped = num.includes(',');
  const fmt = (v: number) => prefix + (grouped ? v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : v.toFixed(decimals)) + suffix;
  return <AnimatedNumber value={n} countFrom={0} decimals={decimals} format={fmt} />;
}

interface Props {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: ReactNode;
  color: string;
  trend?: string;
}

export default function KpiCard({ title, value, subtitle, icon, color, trend }: Props) {
  const theme = useTheme();
  const fg = theme.palette.text.primary;
  const fgMuted = theme.palette.text.secondary;

  return (
    <Card
      sx={{
        height: '100%',
        width: '100%',
        borderRadius: '20px',
        borderLeft: `4px solid ${color}`,
      }}
    >
      <CardContent sx={{ p: 2.5, '&:last-child': { pb: 2.5 } }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Box>
            <Typography variant="body2" sx={{ color: fgMuted, fontSize: '0.75rem', mb: 0.5 }}>
              {title}
            </Typography>
            <Typography variant="h4" sx={{ color: fg, fontSize: '1.75rem' }}>
              <KpiValue value={value} />
            </Typography>
            {subtitle && (
              <Typography variant="caption" sx={{ color: fgMuted, mt: 0.5, display: 'block' }}>
                {subtitle}
              </Typography>
            )}
            {trend && (
              <Typography variant="caption" sx={{ color: trend.startsWith('+') ? '#66BB6A' : '#EF5350', fontWeight: 600, mt: 0.5, display: 'block' }}>
                {trend}
              </Typography>
            )}
          </Box>
          <Box sx={{ p: 1, borderRadius: '50%', bgcolor: alpha(color, 0.1), color }}>
            {icon}
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}
