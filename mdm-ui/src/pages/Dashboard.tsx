import { useState, useEffect } from 'react';
import { Box, Card, CardContent, Typography, alpha, List, ListItem, ListItemText, Chip, Grid2 as Grid, CircularProgress, LinearProgress } from '@mui/material';
import PeopleIcon from '@mui/icons-material/People';
import InventoryIcon from '@mui/icons-material/Inventory2';
import VerifiedIcon from '@mui/icons-material/VerifiedUser';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import MergeTypeIcon from '@mui/icons-material/MergeType';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import CategoryIcon from '@mui/icons-material/Category';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import KpiCard from '../components/KpiCard';
import { statsApi, auditApi } from '../api/client';
import type { DashboardStats } from '../api/client';
import type { AuditEntry } from '../types/models';
import { STAGE_COLORS } from '../types/models';
import { useChartColors } from '../theme/useChartColors';
import { useBrand } from '../config/BrandContext';

const BASE_PIE_COLORS = ['#AB47BC', '#66BB6A', '#FFA726', '#EF5350', '#78909C', '#42A5F5', '#26A69A', '#FF7043'];

export default function Dashboard() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const cc = useChartColors();
  const brand = useBrand();
  const PIE_COLORS = [brand.palette.secondary, ...BASE_PIE_COLORS];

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

  // Top 8 countries plus an 'Other' bucket so every bar keeps a readable label
  const sortedCountries = [...stats.customers_by_country].sort((a, b) => b.count - a.count);
  const otherCount = sortedCountries.slice(8).reduce((n, c) => n + c.count, 0);
  const topCountries = otherCount > 0 ? [...sortedCountries.slice(0, 8), { country: 'Other', count: otherCount }] : sortedCountries;

  return (
    <Box>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" gutterBottom>MDM Command Center</Typography>
        <Typography variant="subtitle1">{brand.name} {brand.tagline}</Typography>
      </Box>

      {/* Row 1: KPI Cards */}
      <Grid container spacing={2.5} sx={{ mb: 3, '& > .MuiGrid2-root': { display: 'flex' } }}>
        <Grid size={{ xs: 12, sm: 6, md: 2.4 }}><KpiCard title="Customers" value={stats.golden_customers} icon={<PeopleIcon />} color="#9AC31C" subtitle={`Golden Records · from ${stats.total_customers} source records`} /></Grid>
        <Grid size={{ xs: 12, sm: 6, md: 2.4 }}><KpiCard title="Total Products" value={stats.total_products} icon={<InventoryIcon />} color="#AB47BC" subtitle="Catalogued items" /></Grid>
        <Grid size={{ xs: 12, sm: 6, md: 2.4 }}><KpiCard title="Avg DQ Score" value={`${((stats.avg_dq_score_customers + stats.avg_dq_score_products) / 2).toFixed(1)}%`} icon={<VerifiedIcon />} color="#42A5F5" subtitle="Across all records" /></Grid>
        <Grid size={{ xs: 12, sm: 6, md: 2.4 }}><KpiCard title="Pending Workflows" value={stats.pending_workflows} icon={<AccountTreeIcon />} color="#FFA726" subtitle="Awaiting action" /></Grid>
        <Grid size={{ xs: 12, sm: 6, md: 2.4 }}><KpiCard title="Match Candidates" value={stats.pending_matches} icon={<MergeTypeIcon />} color="#EF5350" subtitle="Potential duplicates" /></Grid>
      </Grid>

      {/* Row 2: DQ Scores + Completeness gauges */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, md: 3 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="body2" sx={{ color: cc.fgMuted, fontSize: '0.75rem', mb: 1 }}>Customer Data Quality</Typography>
            <Typography variant="h4" sx={{ color: cc.fg, mb: 0.5 }}>{stats.avg_dq_score_customers.toFixed(1)}%</Typography>
            <LinearProgress variant="determinate" value={stats.avg_dq_score_customers} sx={{ height: 8, borderRadius: 4, bgcolor: alpha('#9AC31C', 0.15), '& .MuiLinearProgress-bar': { bgcolor: '#9AC31C', borderRadius: 4 } }} />
            <Typography variant="caption" sx={{ color: cc.fgMuted, mt: 1, display: 'block' }}>Completeness: {stats.avg_completeness_customers.toFixed(1)}%</Typography>
          </CardContent></Card>
        </Grid>
        <Grid size={{ xs: 12, md: 3 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="body2" sx={{ color: cc.fgMuted, fontSize: '0.75rem', mb: 1 }}>Product Data Quality</Typography>
            <Typography variant="h4" sx={{ color: cc.fg, mb: 0.5 }}>{stats.avg_dq_score_products.toFixed(1)}%</Typography>
            <LinearProgress variant="determinate" value={stats.avg_dq_score_products} sx={{ height: 8, borderRadius: 4, bgcolor: alpha('#AB47BC', 0.15), '& .MuiLinearProgress-bar': { bgcolor: '#AB47BC', borderRadius: 4 } }} />
            <Typography variant="caption" sx={{ color: cc.fgMuted, mt: 1, display: 'block' }}>Completeness: {stats.avg_completeness_products.toFixed(1)}%</Typography>
          </CardContent></Card>
        </Grid>
        <Grid size={{ xs: 12, md: 3 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="body2" sx={{ color: cc.fgMuted, fontSize: '0.75rem', mb: 1 }}>Mastering Rate</Typography>
            <Typography variant="h4" sx={{ color: cc.fg, mb: 0.5 }}>{masteredPct}%</Typography>
            <LinearProgress variant="determinate" value={masteredPct} sx={{ height: 8, borderRadius: 4, bgcolor: alpha('#66BB6A', 0.15), '& .MuiLinearProgress-bar': { bgcolor: '#66BB6A', borderRadius: 4 } }} />
            <Typography variant="caption" sx={{ color: cc.fgMuted, mt: 1, display: 'block' }}>{stats.mastered_records} of {stats.live_records} source records linked to a Golden Record</Typography>
          </CardContent></Card>
        </Grid>
        <Grid size={{ xs: 12, md: 3 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="body2" sx={{ color: cc.fgMuted, fontSize: '0.75rem', mb: 1 }}>Product Published Rate</Typography>
            <Typography variant="h4" sx={{ color: cc.fg, mb: 0.5 }}>{pubRateProd}%</Typography>
            <LinearProgress variant="determinate" value={pubRateProd} sx={{ height: 8, borderRadius: 4, bgcolor: alpha('#42A5F5', 0.15), '& .MuiLinearProgress-bar': { bgcolor: '#42A5F5', borderRadius: 4 } }} />
            <Typography variant="caption" sx={{ color: cc.fgMuted, mt: 1, display: 'block' }}>{stats.published_products} published of {stats.total_products}</Typography>
          </CardContent></Card>
        </Grid>
      </Grid>

      {/* Row 3: Lifecycle charts */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
              <TrendingUpIcon sx={{ color: '#66BB6A', fontSize: 20 }} />
              <Typography variant="h6" sx={{ fontSize: '0.95rem' }}>Customer Lifecycle Distribution</Typography>
            </Box>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={customerStageData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={cc.gridStroke} />
                <XAxis type="number" stroke={cc.axisStroke} fontSize={12} />
                <YAxis dataKey="stage" type="category" width={90} stroke={cc.axisStroke} fontSize={11} />
                <Tooltip contentStyle={cc.tooltipStyle} />
                <Bar dataKey="count" radius={[0, 4, 4, 0]}>{customerStageData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent></Card>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
              <CategoryIcon sx={{ color: '#AB47BC', fontSize: 20 }} />
              <Typography variant="h6" sx={{ fontSize: '0.95rem' }}>Product Lifecycle Distribution</Typography>
            </Box>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={productStageData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={cc.gridStroke} />
                <XAxis type="number" stroke={cc.axisStroke} fontSize={12} />
                <YAxis dataKey="stage" type="category" width={100} stroke={cc.axisStroke} fontSize={11} />
                <Tooltip contentStyle={cc.tooltipStyle} />
                <Bar dataKey="count" radius={[0, 4, 4, 0]}>{productStageData.map((entry, i) => <Cell key={i} fill={entry.fill} />)}</Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent></Card>
        </Grid>
      </Grid>

      {/* Row 4: Segments + Brands */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="h6" sx={{ fontSize: '0.95rem', mb: 2 }}>Customers by Segment</Typography>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={stats.customers_by_segment} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={cc.gridStroke} />
                <XAxis type="number" stroke={cc.axisStroke} fontSize={12} allowDecimals={false} />
                <YAxis dataKey="segment" type="category" width={110} stroke={cc.axisStroke} fontSize={10} interval={0} />
                <Tooltip contentStyle={cc.tooltipStyle} />
                <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                  {stats.customers_by_segment.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent></Card>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="h6" sx={{ fontSize: '0.95rem', mb: 2 }}>Customers by Country</Typography>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={topCountries} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={cc.gridStroke} />
                <XAxis type="number" stroke={cc.axisStroke} fontSize={12} allowDecimals={false} />
                <YAxis dataKey="country" type="category" width={50} stroke={cc.axisStroke} fontSize={11} interval={0} />
                <Tooltip contentStyle={cc.tooltipStyle} />
                <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                  {topCountries.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent></Card>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="h6" sx={{ fontSize: '0.95rem', mb: 2 }}>Products by Brand</Typography>
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={stats.products_by_brand} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" stroke={cc.gridStroke} />
                <XAxis type="number" stroke={cc.axisStroke} fontSize={12} allowDecimals={false} />
                <YAxis dataKey="brand" type="category" width={80} stroke={cc.axisStroke} fontSize={11} />
                <Tooltip contentStyle={cc.tooltipStyle} />
                <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                  {stats.products_by_brand.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent></Card>
        </Grid>
      </Grid>

      {/* Row 5: DQ Rules + Activity + Recent Changes */}
      <Grid container spacing={2.5}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="h6" sx={{ fontSize: '0.95rem', mb: 2 }}>DQ Rules — Pass Rates by Type</Typography>
            {stats.dq_by_type.length === 0 ? (
              <Typography variant="body2" sx={{ color: cc.fgMuted }}>No DQ rules have been evaluated yet. Run a DQ check from the Data Quality page.</Typography>
            ) : (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {stats.dq_by_type.map((rule) => (
                  <Box key={rule.rule_type}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                      <Typography variant="body2" sx={{ fontSize: '0.8rem', color: cc.fg }}>{rule.rule_type}</Typography>
                      <Typography variant="body2" sx={{ fontSize: '0.8rem', fontWeight: 600, color: rule.pass_rate >= 80 ? '#66BB6A' : rule.pass_rate >= 50 ? '#FFA726' : '#EF5350' }}>
                        {rule.pass_rate}%
                      </Typography>
                    </Box>
                    <LinearProgress variant="determinate" value={rule.pass_rate} sx={{
                      height: 6, borderRadius: 3,
                      bgcolor: alpha(rule.pass_rate >= 80 ? '#66BB6A' : rule.pass_rate >= 50 ? '#FFA726' : '#EF5350', 0.15),
                      '& .MuiLinearProgress-bar': { bgcolor: rule.pass_rate >= 80 ? '#66BB6A' : rule.pass_rate >= 50 ? '#FFA726' : '#EF5350', borderRadius: 3 }
                    }} />
                    <Typography variant="caption" sx={{ color: cc.fgMuted }}>{rule.rule_count} rule{rule.rule_count !== 1 ? 's' : ''}</Typography>
                  </Box>
                ))}
              </Box>
            )}
          </CardContent></Card>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="h6" sx={{ fontSize: '0.95rem', mb: 2 }}>Activity Summary (Last 30 Days)</Typography>
            {stats.activity_summary.length === 0 ? (
              <Typography variant="body2" sx={{ color: cc.fgMuted }}>No activity recorded yet.</Typography>
            ) : (
              <List disablePadding>
                {stats.activity_summary.map((item, i) => (
                  <ListItem key={i} disablePadding sx={{ mb: 1.5 }}>
                    <ListItemText
                      primary={
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                          <Chip label={item.action} size="small" sx={{ fontSize: '0.65rem', height: 20, bgcolor: item.action === 'INSERT' ? alpha('#66BB6A', 0.15) : item.action === 'UPDATE' ? alpha('#42A5F5', 0.15) : alpha('#EF5350', 0.15), color: item.action === 'INSERT' ? '#66BB6A' : item.action === 'UPDATE' ? '#42A5F5' : '#EF5350' }} />
                          <Typography variant="body2" sx={{ color: cc.fg, fontSize: '0.8rem', fontWeight: 500 }}>{item.entity_type}</Typography>
                          <Typography variant="body2" sx={{ color: cc.fgMuted, fontSize: '0.8rem', ml: 'auto' }}>{item.count} record{item.count !== 1 ? 's' : ''}</Typography>
                        </Box>
                      }
                    />
                  </ListItem>
                ))}
              </List>
            )}
          </CardContent></Card>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Card sx={{ height: '100%' }}><CardContent>
            <Typography variant="h6" sx={{ fontSize: '0.95rem', mb: 2 }}>Recent Changes</Typography>
            <List disablePadding>
              {audit.slice(0, 8).map((entry) => (
                <ListItem key={entry.id} disablePadding sx={{ mb: 1.5 }}>
                  <ListItemText
                    primary={
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Chip label={entry.action} size="small" sx={{ fontSize: '0.65rem', height: 20, bgcolor: entry.action === 'INSERT' ? alpha('#66BB6A', 0.15) : alpha('#9AC31C', 0.15), color: entry.action === 'INSERT' ? '#66BB6A' : '#9AC31C' }} />
                        <Typography variant="body2" sx={{ color: cc.fg, fontSize: '0.8rem', fontWeight: 500 }}>{entry.entity_name}</Typography>
                      </Box>
                    }
                    secondary={<Typography variant="caption" sx={{ color: cc.fgMuted }}>{entry.performed_by} — {new Date(entry.performed_at).toLocaleString()}</Typography>}
                  />
                </ListItem>
              ))}
            </List>
          </CardContent></Card>
        </Grid>
      </Grid>
    </Box>
  );
}
