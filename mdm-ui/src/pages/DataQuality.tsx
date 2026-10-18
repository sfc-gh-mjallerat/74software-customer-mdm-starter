import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box, Typography, Card, CardContent, alpha, Chip, LinearProgress, Grid2 as Grid,
  CircularProgress, Button, Snackbar, Alert, useTheme, IconButton, Tooltip, Collapse,
  TextField, Dialog, DialogTitle, DialogContent, DialogActions, FormControl, InputLabel,
  Select, MenuItem, Switch, FormControlLabel, Tabs, Tab, InputAdornment,
} from '@mui/material';
import { useChartColors } from '../theme/useChartColors';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, ResponsiveContainer, Cell } from 'recharts';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import RefreshIcon from '@mui/icons-material/Refresh';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import CodeIcon from '@mui/icons-material/Code';
import SaveIcon from '@mui/icons-material/Save';
import CloseIcon from '@mui/icons-material/Close';
import SearchIcon from '@mui/icons-material/Search';
import { dqApi } from '../api/client';
import type { DqRuleResult, DqRule } from '../types/models';
import { useUser } from '../context/UserContext';

const severityColor = (s: string) => s === 'ERROR' ? '#EF5350' : '#FFA726';
const rateColor = (r: number) => r >= 90 ? '#66BB6A' : r >= 70 ? '#FFA726' : '#EF5350';

const RULE_TYPES = ['COMPLETENESS', 'VALIDITY', 'CONSISTENCY', 'UNIQUENESS', 'TIMELINESS'];
const SEVERITIES = ['ERROR', 'WARNING', 'INFO'];

interface RuleCardProps {
  rule: DqRule;
  dividerColor: string;
  canEdit: boolean;
  onUpdate: (id: number, body: Partial<DqRule>) => Promise<void>;
  onDelete: (id: number) => Promise<void>;
}

function RuleCard({ rule, dividerColor, canEdit, onUpdate, onDelete }: RuleCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(rule.rule_name);
  const [editType, setEditType] = useState(rule.rule_type);
  const [editSeverity, setEditSeverity] = useState(rule.severity);
  const [editSql, setEditSql] = useState(rule.sql_expression);
  const [saving, setSaving] = useState(false);

  const passRate = rule.total > 0 ? (rule.passed / rule.total) * 100 : 0;

  const handleSave = async () => {
    setSaving(true);
    await onUpdate(rule.id, { rule_name: editName, rule_type: editType, severity: editSeverity, sql_expression: editSql });
    setEditing(false);
    setSaving(false);
  };

  const handleToggle = async () => {
    await onUpdate(rule.id, { is_active: !rule.is_active });
  };

  return (
    <Box sx={{ p: 2, borderRadius: 2, bgcolor: alpha('#000', 0.02), border: `1px solid ${dividerColor}`, mb: 1.5, opacity: rule.is_active ? 1 : 0.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Chip label={rule.severity} size="small" sx={{ fontSize: '0.65rem', bgcolor: alpha(severityColor(rule.severity), 0.15), color: severityColor(rule.severity) }} />
          <Chip label={rule.rule_type} size="small" variant="outlined" sx={{ fontSize: '0.65rem' }} />
          {!rule.is_active && <Chip label="DISABLED" size="small" sx={{ fontSize: '0.6rem', bgcolor: alpha('#9E9E9E', 0.15), color: '#9E9E9E' }} />}
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, color: rule.total > 0 ? rateColor(passRate) : 'text.secondary', mr: 1 }}>{rule.total > 0 ? `${passRate.toFixed(0)}%` : '—'}</Typography>
          <Tooltip title="View SQL"><IconButton size="small" onClick={() => { setExpanded(!expanded); setEditing(false); }}><CodeIcon fontSize="small" /></IconButton></Tooltip>
          {canEdit && <Tooltip title="Edit"><IconButton size="small" onClick={() => { setExpanded(true); setEditing(true); setEditName(rule.rule_name); setEditType(rule.rule_type); setEditSeverity(rule.severity); setEditSql(rule.sql_expression); }}><EditIcon fontSize="small" /></IconButton></Tooltip>}
        </Box>
      </Box>

      {!editing && <Typography variant="body2" sx={{ fontWeight: 500, mb: 0.5 }}>{rule.rule_name}</Typography>}

      {rule.total > 0 && !editing && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <LinearProgress variant="determinate" value={passRate} sx={{ flex: 1, height: 4, borderRadius: 2, bgcolor: alpha(rateColor(passRate), 0.15), '& .MuiLinearProgress-bar': { bgcolor: rateColor(passRate) } }} />
          <Typography variant="caption" color="text.secondary">{rule.passed}/{rule.total}</Typography>
        </Box>
      )}

      <Collapse in={expanded}>
        {editing ? (
          <Box sx={{ mt: 1.5, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
            <TextField size="small" label="Rule Name" value={editName} onChange={e => setEditName(e.target.value)} fullWidth />
            <Box sx={{ display: 'flex', gap: 1 }}>
              <FormControl size="small" sx={{ flex: 1 }}><InputLabel>Type</InputLabel><Select value={editType} label="Type" onChange={e => setEditType(e.target.value)}>{RULE_TYPES.map(t => <MenuItem key={t} value={t}>{t}</MenuItem>)}</Select></FormControl>
              <FormControl size="small" sx={{ flex: 1 }}><InputLabel>Severity</InputLabel><Select value={editSeverity} label="Severity" onChange={e => setEditSeverity(e.target.value)}>{SEVERITIES.map(s => <MenuItem key={s} value={s}>{s}</MenuItem>)}</Select></FormControl>
            </Box>
            <TextField size="small" label="SQL Expression" value={editSql} onChange={e => setEditSql(e.target.value)} fullWidth multiline rows={2} sx={{ '& textarea': { fontFamily: 'monospace', fontSize: '0.8rem' } }} />
            <Box sx={{ display: 'flex', gap: 1, justifyContent: 'space-between' }}>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <FormControlLabel control={<Switch checked={rule.is_active} onChange={handleToggle} size="small" />} label={<Typography variant="caption">Active</Typography>} />
                <Button size="small" color="error" startIcon={<DeleteIcon />} onClick={() => onDelete(rule.id)}>Delete</Button>
              </Box>
              <Box sx={{ display: 'flex', gap: 1 }}>
                <Button size="small" onClick={() => { setEditing(false); setExpanded(false); }} startIcon={<CloseIcon />}>Cancel</Button>
                <Button size="small" variant="contained" onClick={handleSave} disabled={saving} startIcon={saving ? <CircularProgress size={14} /> : <SaveIcon />}>Save</Button>
              </Box>
            </Box>
          </Box>
        ) : (
          <Box sx={{ mt: 1.5, p: 1.5, bgcolor: alpha('#000', 0.03), borderRadius: 1, border: `1px solid ${dividerColor}` }}>
            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 0.5 }}>SQL Expression — {rule.rule_code}</Typography>
            <Typography variant="body2" sx={{ fontFamily: 'monospace', fontSize: '0.8rem', whiteSpace: 'pre-wrap' }}>{rule.sql_expression}</Typography>
          </Box>
        )}
      </Collapse>
    </Box>
  );
}

type NewRule = { entity_type: string; rule_code: string; rule_name: string; rule_type: string; severity: string; sql_expression: string };
const EMPTY_RULE: NewRule = { entity_type: 'PRODUCT', rule_code: '', rule_name: '', rule_type: 'COMPLETENESS', severity: 'WARNING', sql_expression: '' };

export default function DataQuality() {
  const theme = useTheme();
  const cc = useChartColors();
  const fgMuted = theme.palette.text.secondary;
  const dividerColor = theme.palette.divider;
  const [summaryRules, setSummaryRules] = useState<DqRuleResult[]>([]);
  const [fullRules, setFullRules] = useState<DqRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningCustomer, setRunningCustomer] = useState(false);
  const [runningProduct, setRunningProduct] = useState(false);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'error' | 'info' } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newRule, setNewRule] = useState<NewRule>({ ...EMPTY_RULE });
  const [creating, setCreating] = useState(false);
  const { canEdit } = useUser();
  const [tab, setTab] = useState(0);
  const [searchCustomer, setSearchCustomer] = useState('');
  const [searchProduct, setSearchProduct] = useState('');

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [summary, rules] = await Promise.all([dqApi.summary(), dqApi.listRules()]);
      setSummaryRules(summary);
      setFullRules(rules);
    } catch (e) { setSnack({ msg: `Failed to load: ${(e as Error).message}`, severity: 'error' }); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  const runDq = async (entityType: string) => {
    const setRunning = entityType === 'CUSTOMER' ? setRunningCustomer : setRunningProduct;
    try {
      setRunning(true);
      setSnack({ msg: `Evaluating ${entityType} DQ rules...`, severity: 'info' });
      await dqApi.run(entityType);
      await fetchData();
      setSnack({ msg: `DQ evaluation complete for ${entityType} — scores updated`, severity: 'success' });
    } catch (e) { setSnack({ msg: `DQ run failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setRunning(false); }
  };

  const runAll = async () => {
    try {
      setRunningCustomer(true); setRunningProduct(true);
      setSnack({ msg: 'Evaluating ALL DQ rules...', severity: 'info' });
      await dqApi.runAll();
      await fetchData();
      setSnack({ msg: 'DQ evaluation complete for ALL — scores updated', severity: 'success' });
    } catch (e) { setSnack({ msg: `DQ run failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setRunningCustomer(false); setRunningProduct(false); }
  };

  const handleUpdateRule = async (id: number, body: Partial<DqRule>) => {
    try {
      await dqApi.updateRule(id, body);
      await fetchData();
      setSnack({ msg: 'Rule updated', severity: 'success' });
    } catch (e) { setSnack({ msg: `Update failed: ${(e as Error).message}`, severity: 'error' }); }
  };

  const handleDeleteRule = async (id: number) => {
    if (!window.confirm('Delete this DQ rule and all its results?')) return;
    try {
      await dqApi.deleteRule(id);
      await fetchData();
      setSnack({ msg: 'Rule deleted', severity: 'success' });
    } catch (e) { setSnack({ msg: `Delete failed: ${(e as Error).message}`, severity: 'error' }); }
  };

  const handleCreate = async () => {
    if (!newRule.rule_code || !newRule.rule_name || !newRule.sql_expression) {
      setSnack({ msg: 'Code, name and SQL expression are required', severity: 'error' });
      return;
    }
    try {
      setCreating(true);
      await dqApi.createRule(newRule);
      setCreateOpen(false);
      setNewRule({ ...EMPTY_RULE });
      await fetchData();
      setSnack({ msg: `Rule ${newRule.rule_code} created — run DQ to evaluate`, severity: 'success' });
    } catch (e) { setSnack({ msg: `Create failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setCreating(false); }
  };

  const currentEntityType = tab === 0 ? 'CUSTOMER' : 'PRODUCT';
  const currentSearch = tab === 0 ? searchCustomer : searchProduct;
  const setCurrentSearch = tab === 0 ? setSearchCustomer : setSearchProduct;
  const isRunning = tab === 0 ? runningCustomer : runningProduct;
  const anyRunning = runningCustomer || runningProduct;

  const tabRules = useMemo(() => fullRules.filter(r => r.entity_type === currentEntityType), [fullRules, currentEntityType]);
  const tabSummary = useMemo(() => summaryRules.filter(r => {
    const rule = fullRules.find(fr => fr.rule_code === r.rule_code);
    return rule?.entity_type === currentEntityType;
  }), [summaryRules, fullRules, currentEntityType]);

  const filteredRules = useMemo(() => {
    if (!currentSearch.trim()) return tabRules;
    const q = currentSearch.toLowerCase();
    return tabRules.filter(r =>
      r.rule_name.toLowerCase().includes(q)
      || r.rule_code.toLowerCase().includes(q)
      || r.rule_type.toLowerCase().includes(q)
      || r.severity.toLowerCase().includes(q)
    );
  }, [tabRules, currentSearch]);

  const customerRules = useMemo(() => fullRules.filter(r => r.entity_type === 'CUSTOMER'), [fullRules]);
  const productRules = useMemo(() => fullRules.filter(r => r.entity_type === 'PRODUCT'), [fullRules]);

  const tabPass = tabSummary.reduce((a, r) => a + r.passed, 0);
  const tabTotal = tabSummary.reduce((a, r) => a + r.total, 0);
  const tabRate = tabTotal > 0 ? (tabPass / tabTotal) * 100 : 0;
  const tabChart = tabSummary.map(r => ({ name: r.rule_code, pass_rate: r.pass_rate, fill: rateColor(r.pass_rate) }));
  const hasResults = tabTotal > 0;

  if (loading && summaryRules.length === 0) return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 10 }}><CircularProgress /></Box>;

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Box>
          <Typography variant="h4" gutterBottom>Data Quality</Typography>
          <Typography variant="subtitle1">
            {fullRules.length} rules defined ({fullRules.filter(r => r.is_active).length} active)
          </Typography>
        </Box>
        {canEdit && <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant="outlined" startIcon={<AddIcon />} onClick={() => { setNewRule({ ...EMPTY_RULE, entity_type: currentEntityType }); setCreateOpen(true); }} size="small">New Rule</Button>
          <Button variant="contained" startIcon={isRunning ? <CircularProgress size={16} /> : <PlayArrowIcon />} onClick={() => runDq(currentEntityType)} disabled={anyRunning}>
            Run {currentEntityType === 'CUSTOMER' ? 'Customer' : 'Product'} DQ
          </Button>
          <Button variant="outlined" startIcon={anyRunning ? <CircularProgress size={16} /> : <RefreshIcon />} onClick={runAll} disabled={anyRunning} size="small">Run All</Button>
        </Box>}
      </Box>

      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)}>
          <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Customers<Chip size="small" label={customerRules.length} color="primary" sx={{ height: 18, fontSize: '0.65rem' }} /></Box>} />
          <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Products<Chip size="small" label={productRules.length} color="primary" sx={{ height: 18, fontSize: '0.65rem' }} /></Box>} />
        </Tabs>
      </Box>

      {!hasResults && (
        <Card sx={{ p: 4, mb: 3, textAlign: 'center', border: `1px dashed ${alpha('#FFA726', 0.3)}` }}>
          <Typography variant="h6" sx={{ color: '#FFA726', mb: 1 }}>No {currentEntityType.toLowerCase()} DQ results yet</Typography>
          {canEdit ? (<>
            <Typography variant="body2" sx={{ color: fgMuted, mb: 2 }}>
              Click "Run {currentEntityType === 'CUSTOMER' ? 'Customer' : 'Product'} DQ" to evaluate {tabRules.filter(r => r.is_active).length} active rules.
            </Typography>
            <Button variant="contained" startIcon={<PlayArrowIcon />} onClick={() => runDq(currentEntityType)} disabled={anyRunning}>
              {isRunning ? 'Evaluating...' : `Run ${currentEntityType === 'CUSTOMER' ? 'Customer' : 'Product'} DQ Now`}
            </Button>
          </>) : (
            <Typography variant="body2" sx={{ color: fgMuted }}>
              DQ evaluation has not been run yet. Contact an admin or steward to trigger a run.
            </Typography>
          )}
        </Card>
      )}

      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, md: 3 }}><Card><CardContent sx={{ textAlign: 'center' }}><Typography variant="body2" sx={{ color: fgMuted, mb: 1 }}>Pass Rate</Typography><Typography variant="h3" sx={{ color: hasResults ? rateColor(tabRate) : alpha('#fff', 0.3), fontWeight: 700 }}>{hasResults ? `${tabRate.toFixed(1)}%` : '—'}</Typography><Typography variant="caption" sx={{ color: fgMuted }}>{tabPass} / {tabTotal} passed</Typography></CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 3 }}><Card><CardContent sx={{ textAlign: 'center' }}><Typography variant="body2" sx={{ color: fgMuted, mb: 1 }}>Active Rules</Typography><Typography variant="h3" sx={{ fontWeight: 700 }}>{tabRules.filter(r => r.is_active).length}</Typography><Typography variant="caption" sx={{ color: fgMuted }}>{tabRules.filter(r => r.severity === 'ERROR' && r.is_active).length} errors, {tabRules.filter(r => r.severity === 'WARNING' && r.is_active).length} warnings</Typography></CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 3 }}><Card><CardContent sx={{ textAlign: 'center' }}><Typography variant="body2" sx={{ color: fgMuted, mb: 1 }}>Failing</Typography><Typography variant="h3" sx={{ color: '#EF5350', fontWeight: 700 }}>{hasResults ? tabSummary.filter(r => r.pass_rate < 100).length : '—'}</Typography></CardContent></Card></Grid>
        <Grid size={{ xs: 12, md: 3 }}><Card><CardContent sx={{ textAlign: 'center' }}><Typography variant="body2" sx={{ color: fgMuted, mb: 1 }}>Perfect</Typography><Typography variant="h3" sx={{ color: '#66BB6A', fontWeight: 700 }}>{hasResults ? tabSummary.filter(r => r.pass_rate === 100).length : '—'}</Typography></CardContent></Card></Grid>
      </Grid>

      {hasResults && (
        <Card sx={{ mb: 3 }}><CardContent><Typography variant="h6" sx={{ fontSize: '0.95rem', mb: 2 }}>Pass Rate by Rule</Typography><ResponsiveContainer width="100%" height={340}><BarChart data={tabChart} margin={{ left: 20, bottom: 10 }}><CartesianGrid strokeDasharray="3 3" stroke={cc.gridStroke} /><XAxis dataKey="name" stroke={cc.axisStroke} fontSize={10} angle={-30} textAnchor="end" height={100} interval={0} /><YAxis domain={[0, 100]} stroke={cc.axisStroke} fontSize={12} /><RTooltip contentStyle={cc.tooltipStyle} /><Bar dataKey="pass_rate" radius={[4, 4, 0, 0]}>{tabChart.map((e, i) => <Cell key={i} fill={e.fill} />)}</Bar></BarChart></ResponsiveContainer></CardContent></Card>
      )}

      <TextField
        size="small"
        placeholder={`Search ${currentEntityType.toLowerCase()} rules...`}
        value={currentSearch}
        onChange={(e) => setCurrentSearch(e.target.value)}
        sx={{ mb: 2, width: 360 }}
        slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
      />

      {filteredRules.map(r => <RuleCard key={r.id} rule={r} dividerColor={dividerColor} canEdit={canEdit} onUpdate={handleUpdateRule} onDelete={handleDeleteRule} />)}
      {filteredRules.length === 0 && !loading && (
        <Card sx={{ p: 3, textAlign: 'center' }}><Typography variant="body2" sx={{ color: fgMuted }}>{currentSearch ? 'No rules match this search' : `No ${currentEntityType.toLowerCase()} rules defined`}</Typography></Card>
      )}

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Create DQ Rule</DialogTitle>
        <DialogContent dividers>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
            <Box sx={{ display: 'flex', gap: 2 }}>
              <FormControl size="small" sx={{ flex: 1 }}><InputLabel>Entity Type</InputLabel><Select value={newRule.entity_type} label="Entity Type" onChange={e => setNewRule(p => ({ ...p, entity_type: e.target.value }))}><MenuItem value="CUSTOMER">CUSTOMER</MenuItem><MenuItem value="PRODUCT">PRODUCT</MenuItem></Select></FormControl>
              <TextField size="small" label="Rule Code" value={newRule.rule_code} onChange={e => setNewRule(p => ({ ...p, rule_code: e.target.value.toUpperCase() }))} sx={{ flex: 1 }} placeholder="e.g. PRD_VALID_UOM" />
            </Box>
            <TextField size="small" label="Rule Name" value={newRule.rule_name} onChange={e => setNewRule(p => ({ ...p, rule_name: e.target.value }))} fullWidth placeholder="e.g. Product must have valid unit of measure" />
            <Box sx={{ display: 'flex', gap: 2 }}>
              <FormControl size="small" sx={{ flex: 1 }}><InputLabel>Type</InputLabel><Select value={newRule.rule_type} label="Type" onChange={e => setNewRule(p => ({ ...p, rule_type: e.target.value }))}>{RULE_TYPES.map(t => <MenuItem key={t} value={t}>{t}</MenuItem>)}</Select></FormControl>
              <FormControl size="small" sx={{ flex: 1 }}><InputLabel>Severity</InputLabel><Select value={newRule.severity} label="Severity" onChange={e => setNewRule(p => ({ ...p, severity: e.target.value }))}>{SEVERITIES.map(s => <MenuItem key={s} value={s}>{s}</MenuItem>)}</Select></FormControl>
            </Box>
            <TextField size="small" label="SQL Expression" value={newRule.sql_expression} onChange={e => setNewRule(p => ({ ...p, sql_expression: e.target.value }))} fullWidth multiline rows={3} placeholder="e.g. unit_of_measure IS NOT NULL AND unit_of_measure IN ('EACH','REAM','BOX','SET','ROLL','BOTTLE')" sx={{ '& textarea': { fontFamily: 'monospace', fontSize: '0.8rem' } }} />
            <Typography variant="caption" sx={{ color: fgMuted }}>
              The SQL expression is evaluated as a boolean against each row in the entity table.
              Use column names directly (e.g. <code>sku IS NOT NULL</code>, <code>list_price &gt; 0</code>).
            </Typography>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateOpen(false)}>Cancel</Button>
          <Button variant="contained" onClick={handleCreate} disabled={creating} startIcon={creating ? <CircularProgress size={14} /> : <AddIcon />}>Create Rule</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}><Alert severity={snack?.severity ?? 'success'} onClose={() => setSnack(null)} variant="filled">{snack?.msg}</Alert></Snackbar>
    </Box>
  );
}
