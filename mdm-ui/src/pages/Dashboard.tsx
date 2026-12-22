import { useState, useEffect, type ReactNode } from 'react';
import { Box, Card, CardContent, Typography, alpha, Chip, Grid2 as Grid, CircularProgress, useTheme, Divider } from '@mui/material';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import MergeTypeIcon from '@mui/icons-material/MergeType';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import CategoryIcon from '@mui/icons-material/Category';
import PublicIcon from '@mui/icons-material/Public';
import PieChartIcon from '@mui/icons-material/DonutLarge';
import RuleIcon from '@mui/icons-material/Rule';
import BoltIcon from '@mui/icons-material/Bolt';
import HistoryIcon from '@mui/icons-material/History';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { useNavigate } from 'react-router-dom';
import { m } from 'motion/react';
import { statsApi, auditApi } from '../api/client';
import type { DashboardStats } from '../api/client';
import type { AuditEntry } from '../types/models';
import { STAGE_COLORS } from '../types/models';
import { useChartColors } from '../theme/useChartColors';
import { useBrand } from '../config/BrandContext';
import { AnimatedNumber } from '../theme/motion';

const BASE_COLORS = ['#AB47BC', '#42A5F5', '#FFA726', '#26A69A', '#EF5350', '#78909C', '#FF7043'];
const GOOD = '#66BB6A', MID = '#FFA726', BAD = '#EF5350';
const rateColor = (v: number) => (v >= 80 ? GOOD : v >= 50 ? MID : BAD);

/** Staggered fade-up for each block of the page. */
function Reveal({ i, children }: { i: number; children: ReactNode }) {
  return (
    <m.div style={{ height: '100%' }} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i, duration: 0.35 }}>
      {children}
    </m.div>
  );
}

/** Circular gauge with the value counting up in the middle. */
function Ring({ value, color, size = 96 }: { value: number; color: string; size?: number }) {
  const stroke = 9, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(100, value));
  return (
    <Box sx={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={alpha(color, 0.15)} strokeWidth={stroke} />
        <m.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - v / 100) }} transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }}
          style={{ filter: `drop-shadow(0 0 6px ${alpha(color, 0.5)})` }} />
      </svg>
      <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Typography sx={{ fontWeight: 800, fontSize: size > 90 ? '1.35rem' : '1.1rem', letterSpacing: '-0.02em' }}>
          <AnimatedNumber value={Math.round(v)} countFrom={0} format={n => `${n}%`} />
        </Typography>
      </Box>
    </Box>
  );
}

function SectionTitle({ icon, title, color }: { icon: ReactNode; title: string; color: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 2 }}>
      <Box sx={{ width: 30, height: 30, borderRadius: '10px', display: 'grid', placeItems: 'center', bgcolor: alpha(color, 0.14), color, '& svg': { fontSize: 18 } }}>{icon}</Box>
      <Typography variant="h6" sx={{ fontSize: '0.95rem' }}>{title}</Typography>
    </Box>
  );
}

export default function Dashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const cc = useChartColors();
  const brand = useBrand();
  const theme = useTheme();
  const navigate = useNavigate();
  const p = brand.palette;
  const isDark = theme.palette.mode === 'dark';
  const COLORS = [p.secondary, ...BASE_COLORS];

  useEffect(() => {
    Promise.all([statsApi.dashboard(), auditApi.list()])
      .then(([s, a]) => { setStats(s); setAudit(a); })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !stats) return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 10 }}><CircularProgress /></Box>;

  const customerStageData = Object.entries(stats.customers_by_stage).filter(([, v]) => v > 0).map(([stage, count]) => ({ stage, count, fill: STAGE_COLORS[stage] || '#78909C' }));
  const productStageData = Object.entries(stats.products_by_stage).filter(([, v]) => v > 0).map(([stage, count]) => ({ stage, count, fill: STAGE_COLORS[stage] || '#78909C' }));
  const masteredPct = stats.live_records > 0 ? Math.round((stats.mastered_records / stats.live_records) * 100) : 0;
  const pubRateProd = stats.total_products > 0 ? Math.round((stats.published_products / stats.total_products) * 100) : 0;
  const avgDq = (stats.avg_dq_score_customers + stats.avg_dq_score_products) / 2;
  const duplicatesAbsorbed = Math.max(0, stats.total_customers - stats.golden_customers);

  // Top 8 countries plus an 'Other' bucket so every bar keeps a readable label
  const sortedCountries = [...stats.customers_by_country].sort((a, b) => b.count - a.count);
  const otherCount = sortedCountries.slice(8).reduce((n, c) => n + c.count, 0);
  const topCountries = otherCount > 0 ? [...sortedCountries.slice(0, 8), { country: 'Other', count: otherCount }] : sortedCountries;

  const glass = {
    bgcolor: isDark ? alpha(theme.palette.background.paper, 0.6) : alpha('#fff', 0.85),
    border: `1px solid ${isDark ? alpha('#fff', 0.07) : alpha(p.primary, 0.08)}`,
  };

  const bars = (id: string, data: object[], key: string, width: number, colorOf: (i: number, d: Record<string, unknown>) => string) => (
    <ResponsiveContainer width="100%" height={220}>
      <BarChart data={data} layout="vertical" barCategoryGap={8}>
        <defs>
          {data.map((d, i) => (
            <linearGradient key={i} id={`${id}-${i}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={colorOf(i, d as Record<string, unknown>)} stopOpacity={0.35} />
              <stop offset="100%" stopColor={colorOf(i, d as Record<string, unknown>)} stopOpacity={1} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid horizontal={false} stroke={alpha(cc.gridStroke, 0.5)} />
        <XAxis type="number" stroke={cc.axisStroke} fontSize={11} allowDecimals={false} axisLine={false} tickLine={false} />
        <YAxis dataKey={key} type="category" width={width} stroke={cc.axisStroke} fontSize={11} interval={0} axisLine={false} tickLine={false} />
        <Tooltip contentStyle={{ ...cc.tooltipStyle, borderRadius: 12 }} cursor={{ fill: alpha(p.secondary, 0.06) }} />
        <Bar dataKey="count" radius={[0, 8, 8, 0]} animationDuration={900}>
          {data.map((_, i) => <Cell key={i} fill={`url(#${id}-${i})`} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );

  const keyFigures = [
    { label: 'Golden customers', value: stats.golden_customers },
    { label: 'Source records', value: stats.total_customers },
    { label: 'Duplicates absorbed', value: duplicatesAbsorbed },
    { label: 'Products', value: stats.total_products },
  ];

  const gauges = [
    { label: 'Customer data quality', value: stats.avg_dq_score_customers, sub: `Completeness ${stats.avg_completeness_customers.toFixed(1)}%`, color: p.secondary, path: '/data-quality' },
    { label: 'Product data quality', value: stats.avg_dq_score_products, sub: `Completeness ${stats.avg_completeness_products.toFixed(1)}%`, color: '#AB47BC', path: '/data-quality' },
    { label: 'Mastering rate', value: masteredPct, sub: `${stats.mastered_records} of ${stats.live_records} records linked to a Golden ID`, color: GOOD, path: '/golden' },
    { label: 'Products published', value: pubRateProd, sub: `${stats.published_products} published of ${stats.total_products}`, color: '#42A5F5', path: '/products' },
  ];

  const actions = [
    { label: 'Match candidates', value: stats.pending_matches, sub: 'Potential duplicates to review', color: BAD, icon: <MergeTypeIcon />, path: '/match-merge' },
    { label: 'Pending workflows', value: stats.pending_workflows, sub: 'Awaiting a steward', color: MID, icon: <AccountTreeIcon />, path: '/workflows' },
  ];

  return (
    <Box>
      {/* Hero: brand gradient, live sources and the key figures */}
      <Reveal i={0}>
        <Box sx={{
          position: 'relative', overflow: 'hidden', borderRadius: '28px', mb: 3, px: { xs: 3, md: 5 }, py: { xs: 3, md: 4 },
          color: '#fff',
          background: `linear-gradient(120deg, ${p.primaryDark} 0%, ${p.primary} 55%, ${p.accent} 120%)`,
          boxShadow: `0 20px 60px ${alpha(p.primary, 0.35)}`,
        }}>
          <Box sx={{ position: 'absolute', width: 420, height: 420, borderRadius: '50%', right: -120, top: -180, background: `radial-gradient(circle, ${alpha(p.secondary, 0.45)} 0%, transparent 70%)` }} />
          <Box sx={{ position: 'absolute', width: 360, height: 360, borderRadius: '50%', left: '35%', bottom: -260, background: `radial-gradient(circle, ${alpha('#fff', 0.14)} 0%, transparent 70%)` }} />
          <Box component="img" src="/logos/snowflake.png" alt="" aria-hidden sx={{ position: 'absolute', width: 220, right: 32, bottom: -60, opacity: 0.08, animation: 'hero-spin 80s linear infinite', '@keyframes hero-spin': { to: { transform: 'rotate(360deg)' } }, '@media (prefers-reduced-motion: reduce)': { animation: 'none' } }} />

          <Box sx={{ position: 'relative', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2 }}>
            <Box>
              <Typography sx={{ fontSize: '0.72rem', letterSpacing: '0.18em', fontWeight: 700, opacity: 0.75, textTransform: 'uppercase', mb: 1 }}>
                {brand.fullName || brand.name} · Master Data Management
              </Typography>
              <Typography sx={{ fontSize: { xs: '2rem', md: '2.6rem' }, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1.05 }}>
                MDM Command Center
              </Typography>
              <Typography sx={{ mt: 1, opacity: 0.8, maxWidth: 560, fontSize: '0.95rem' }}>{brand.tagline}</Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
              {['Salesforce Axway', 'Salesforce SBS', 'Workday'].map((s, i) => (
                <Chip key={s} label={s} size="small" icon={<Box component="span" sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: i < 2 ? p.secondary : '#fff', ml: '8px !important', boxShadow: `0 0 8px ${p.secondary}` }} />}
                  sx={{ color: '#fff', bgcolor: alpha('#fff', 0.12), border: `1px solid ${alpha('#fff', 0.2)}`, backdropFilter: 'blur(8px)', fontWeight: 600 }} />
              ))}
            </Box>
          </Box>

          <Box sx={{ position: 'relative', mt: 4, display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: { xs: 2.5, md: 0 } }}>
            {keyFigures.map((k, i) => (
              <Box key={k.label} sx={{ px: { md: 3 }, '&:first-of-type': { pl: { md: 0 } }, borderLeft: { md: i ? `1px solid ${alpha('#fff', 0.18)}` : 'none' } }}>
                <Typography sx={{ fontSize: { xs: '2rem', md: '2.6rem' }, fontWeight: 800, letterSpacing: '-0.03em', lineHeight: 1 }}>
                  <AnimatedNumber value={k.value} countFrom={0} format={n => n.toLocaleString('en-US')} />
                </Typography>
                <Typography sx={{ mt: 0.75, fontSize: '0.8rem', opacity: 0.75, fontWeight: 500 }}>{k.label}</Typography>
              </Box>
            ))}
          </Box>
        </Box>
      </Reveal>

      {/* Gauges + what needs attention */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, lg: 8 }}>
          <Reveal i={1}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3 }}>
              <SectionTitle icon={<PieChartIcon />} title="Health of the master data" color={p.secondary} />
              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 2 }}>
                {gauges.map(g => (
                  <Box key={g.label} onClick={() => navigate(g.path)} sx={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 1.25, p: 1.5, borderRadius: '14px', cursor: 'pointer',
                    transition: 'background 0.2s', '&:hover': { bgcolor: alpha(g.color, 0.06) },
                  }}>
                    <Ring value={g.value} color={g.color} />
                    <Typography variant="body2" sx={{ fontWeight: 600, color: cc.fg }}>{g.label}</Typography>
                    <Typography variant="caption" sx={{ color: cc.fgMuted, lineHeight: 1.3 }}>{g.sub}</Typography>
                  </Box>
                ))}
              </Box>
            </CardContent></Card>
          </Reveal>
        </Grid>
        <Grid size={{ xs: 12, lg: 4 }}>
          <Reveal i={2}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3, display: 'flex', flexDirection: 'column', gap: 1.5, height: '100%' }}>
              <SectionTitle icon={<BoltIcon />} title="Needs your attention" color={MID} />
              {actions.map(a => (
                <Box key={a.label} onClick={() => navigate(a.path)} sx={{
                  display: 'flex', alignItems: 'center', gap: 2, p: 2, borderRadius: '14px', cursor: 'pointer', flex: 1,
                  background: `linear-gradient(135deg, ${alpha(a.color, 0.14)} 0%, ${alpha(a.color, 0.03)} 100%)`,
                  border: `1px solid ${alpha(a.color, 0.25)}`, transition: 'transform 0.2s',
                  '&:hover': { transform: 'translateX(4px)' }, '&:hover .go': { opacity: 1 },
                }}>
                  <Box sx={{ width: 44, height: 44, borderRadius: '12px', display: 'grid', placeItems: 'center', bgcolor: a.color, color: '#fff', boxShadow: `0 6px 18px ${alpha(a.color, 0.45)}` }}>{a.icon}</Box>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: '1.6rem', fontWeight: 800, lineHeight: 1, color: cc.fg }}><AnimatedNumber value={a.value} countFrom={0} /></Typography>
                    <Typography variant="body2" sx={{ fontWeight: 600, color: cc.fg }}>{a.label}</Typography>
                    <Typography variant="caption" sx={{ color: cc.fgMuted }}>{a.sub}</Typography>
                  </Box>
                  <ArrowForwardIcon className="go" sx={{ opacity: 0.3, transition: 'opacity 0.2s', color: a.color }} />
                </Box>
              ))}
              <Divider sx={{ my: 0.5 }} />
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="caption" sx={{ color: cc.fgMuted }}>Average DQ score, all records</Typography>
                <Chip size="small" label={`${avgDq.toFixed(1)}%`} sx={{ fontWeight: 700, bgcolor: alpha(rateColor(avgDq), 0.15), color: rateColor(avgDq) }} />
              </Box>
            </CardContent></Card>
          </Reveal>
        </Grid>
      </Grid>

      {/* Lifecycles */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Reveal i={3}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3 }}>
              <SectionTitle icon={<TrendingUpIcon />} title="Customer lifecycle" color={GOOD} />
              {bars('cst', customerStageData, 'stage', 90, (_, d) => String(d.fill))}
            </CardContent></Card>
          </Reveal>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Reveal i={4}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3 }}>
              <SectionTitle icon={<CategoryIcon />} title="Product lifecycle" color="#AB47BC" />
              {bars('pst', productStageData, 'stage', 100, (_, d) => String(d.fill))}
            </CardContent></Card>
          </Reveal>
        </Grid>
      </Grid>

      {/* Segments, countries, brands */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Reveal i={5}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3 }}>
              <SectionTitle icon={<PieChartIcon />} title="Customers by segment" color={p.secondary} />
              {bars('seg', stats.customers_by_segment, 'segment', 110, i => COLORS[i % COLORS.length])}
            </CardContent></Card>
          </Reveal>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Reveal i={6}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3 }}>
              <SectionTitle icon={<PublicIcon />} title="Customers by country" color="#42A5F5" />
              {bars('cty', topCountries, 'country', 50, i => COLORS[i % COLORS.length])}
            </CardContent></Card>
          </Reveal>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Reveal i={7}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3 }}>
              <SectionTitle icon={<CategoryIcon />} title="Products by brand" color="#AB47BC" />
              {bars('brd', stats.products_by_brand, 'brand', 80, i => COLORS[i % COLORS.length])}
            </CardContent></Card>
          </Reveal>
        </Grid>
      </Grid>

      {/* DQ rules, activity, recent changes */}
      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Reveal i={8}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3 }}>
              <SectionTitle icon={<RuleIcon />} title="DQ rules · pass rate by type" color={GOOD} />
              {stats.dq_by_type.length === 0 ? (
                <Typography variant="body2" sx={{ color: cc.fgMuted }}>No DQ rules have been evaluated yet. Run a DQ check from the Data Quality page.</Typography>
              ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.75 }}>
                  {stats.dq_by_type.map(rule => {
                    const c = rateColor(rule.pass_rate);
                    return (
                      <Box key={rule.rule_type}>
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.6 }}>
                          <Typography variant="body2" sx={{ fontSize: '0.8rem', color: cc.fg, fontWeight: 500 }}>{rule.rule_type} <Box component="span" sx={{ color: cc.fgMuted, fontWeight: 400 }}>· {rule.rule_count} rule{rule.rule_count !== 1 ? 's' : ''}</Box></Typography>
                          <Typography variant="body2" sx={{ fontSize: '0.8rem', fontWeight: 700, color: c }}>{rule.pass_rate}%</Typography>
                        </Box>
                        <Box sx={{ height: 8, borderRadius: '22px', bgcolor: alpha(c, 0.12), overflow: 'hidden' }}>
                          <m.div initial={{ width: 0 }} animate={{ width: `${rule.pass_rate}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                            style={{ height: '100%', borderRadius: '22px', background: `linear-gradient(90deg, ${alpha(c, 0.5)}, ${c})` }} />
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
              )}
            </CardContent></Card>
          </Reveal>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Reveal i={9}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3 }}>
              <SectionTitle icon={<BoltIcon />} title="Activity · last 30 days" color="#42A5F5" />
              {stats.activity_summary.length === 0 ? (
                <Typography variant="body2" sx={{ color: cc.fgMuted }}>No activity recorded yet.</Typography>
              ) : (
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.25 }}>
                  {stats.activity_summary.map((item, i) => {
                    const c = item.action === 'INSERT' ? GOOD : item.action === 'UPDATE' ? '#42A5F5' : BAD;
                    return (
                      <Box key={i} sx={{ p: 1.5, borderRadius: '12px', bgcolor: alpha(c, 0.07), border: `1px solid ${alpha(c, 0.18)}` }}>
                        <Typography sx={{ fontSize: '1.3rem', fontWeight: 800, color: cc.fg, lineHeight: 1.1 }}><AnimatedNumber value={item.count} countFrom={0} /></Typography>
                        <Typography variant="caption" sx={{ color: c, fontWeight: 700, letterSpacing: '0.04em' }}>{item.action}</Typography>
                        <Typography variant="caption" sx={{ color: cc.fgMuted, display: 'block' }}>{item.entity_type.toLowerCase()}</Typography>
                      </Box>
                    );
                  })}
                </Box>
              )}
            </CardContent></Card>
          </Reveal>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Reveal i={10}>
            <Card sx={{ ...glass, height: '100%' }}><CardContent sx={{ p: 3 }}>
              <SectionTitle icon={<HistoryIcon />} title="Recent changes" color={p.secondary} />
              <Box sx={{ position: 'relative', pl: 2.5 }}>
                <Box sx={{ position: 'absolute', left: 5, top: 6, bottom: 6, width: 2, borderRadius: 1, bgcolor: alpha(p.secondary, 0.2) }} />
                {audit.slice(0, 7).map(entry => {
                  const c = entry.action === 'INSERT' ? GOOD : entry.action === 'DELETE' ? BAD : p.secondary;
                  return (
                    <Box key={entry.id} sx={{ position: 'relative', mb: 1.6 }}>
                      <Box sx={{ position: 'absolute', left: -22, top: 5, width: 10, height: 10, borderRadius: '50%', bgcolor: c, boxShadow: `0 0 0 3px ${alpha(c, 0.2)}` }} />
                      <Typography variant="body2" sx={{ color: cc.fg, fontSize: '0.82rem', fontWeight: 600, lineHeight: 1.3 }} noWrap>{entry.entity_name}</Typography>
                      <Typography variant="caption" sx={{ color: cc.fgMuted }}>
                        <Box component="span" sx={{ color: c, fontWeight: 700 }}>{entry.action.toLowerCase()}</Box> · {entry.performed_by} · {new Date(entry.performed_at).toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </Typography>
                    </Box>
                  );
                })}
              </Box>
            </CardContent></Card>
          </Reveal>
        </Grid>
      </Grid>
    </Box>
  );
}
