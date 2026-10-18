import { useState, useEffect, useCallback } from 'react';
import {
  Box, Typography, Card, CardContent, alpha, CircularProgress, Chip, useTheme,
  Drawer, Button, IconButton, FormControl, InputLabel, Select, MenuItem,
  Snackbar, Alert,
} from '@mui/material';
import ReactECharts from 'echarts-for-react';
import SaveIcon from '@mui/icons-material/Save';
import CloseIcon from '@mui/icons-material/Close';
import PeopleIcon from '@mui/icons-material/People';
import PersonIcon from '@mui/icons-material/Person';
import { useUser, getCurrentUserEmail } from '../context/UserContext';
import { useBrand } from '../config/BrandContext';
import StageChip from './StageChip';
import DqScoreBar from './DqScoreBar';

type CustomerNode = { id: string; name: string; tradeName: string | null; country: string | null; type: string | null; stage: string; dqScore: number | null; parentId: string | null; children: CustomerNode[] };

const stageColor: Record<string, string> = { ACTIVE: '#66BB6A', VALIDATED: '#9AC31C', REVIEW: '#FFA726', DRAFT: '#78909C', SUSPENDED: '#EF5350', ARCHIVED: '#9E9E9E' };
const CUSTOMER_TYPES = ['ENTERPRISE', 'SMB', 'PROSPECT', 'PUBLIC_SECTOR'];
const API = '/api/hierarchy';
const hdrs = () => ({ 'Content-Type': 'application/json', 'x-mdm-user': getCurrentUserEmail() });

function flattenCustomers(nodes: CustomerNode[]): CustomerNode[] {
  const result: CustomerNode[] = [];
  function walk(n: CustomerNode) { result.push(n); n.children.forEach(walk); }
  nodes.forEach(walk);
  return result;
}

function customerToEcharts(nodes: CustomerNode[], rootName: string, rootColor: string): unknown {
  function convert(n: CustomerNode): unknown {
    const color = stageColor[n.stage] || '#78909C';
    return {
      name: n.name, value: n.dqScore, _custId: n.id,
      itemStyle: { color, borderColor: color },
      label: { formatter: `${n.name}\n{subLabel|${n.country || ''}}`, rich: { subLabel: { fontSize: 11, color: 'rgba(255,255,255,0.6)', lineHeight: 16 } } },
      children: n.children.map(convert),
    };
  }
  const groups: Record<string, CustomerNode[]> = {};
  nodes.forEach(n => { const g = n.type || 'OTHER'; if (!groups[g]) groups[g] = []; groups[g].push(n); });
  const topLevel: unknown[] = [];
  Object.entries(groups).forEach(([type, custs]) => {
    topLevel.push({
      name: type.replace('_', ' '), _groupType: type,
      itemStyle: { color: '#5C6BC0', borderColor: '#3F51B5' },
      label: { fontSize: 14, fontWeight: 'bold' },
      children: custs.map(convert),
    });
  });
  return { name: rootName, itemStyle: { color: rootColor, borderColor: rootColor }, children: topLevel };
}

export default function CustomerHierarchy() {
  const theme = useTheme();
  const brand = useBrand();
  const isDark = theme.palette.mode === 'dark';
  const fgMuted = theme.palette.text.secondary;
  const dividerColor = theme.palette.divider;
  const { canEdit } = useUser();

  const [customers, setCustomers] = useState<CustomerNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'error' | 'info' } | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedCust, setSelectedCust] = useState<CustomerNode | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [custEditing, setCustEditing] = useState(false);
  const [editCustParent, setEditCustParent] = useState<string>('');
  const [editCustType, setEditCustType] = useState<string>('');
  const [custReparent, setCustReparent] = useState(false);
  const [reparentCustId, setReparentCustId] = useState<string>('');
  const [reparentTargetId, setReparentTargetId] = useState<string>('');

  const fetchData = useCallback(async () => {
    try { setLoading(true); setCustomers(await fetch(`${API}/customers`).then(r => r.json())); }
    catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { fetchData(); }, [fetchData]);

  const allCusts = flattenCustomers(customers);
  const rootCusts = allCusts.filter(c => !c.parentId);
  const parentChildPairs = customers.filter(c => c.children.length > 0).length;

  const handleCustClick = (params: { data?: { _custId?: string; _groupType?: string } }) => {
    if (params.data?._groupType) { setSelectedGroup(params.data._groupType); setSelectedCust(null); setCustEditing(false); setCustReparent(false); return; }
    const custId = params.data?._custId;
    if (!custId) return;
    const cust = allCusts.find(c => c.id === custId);
    if (cust) { setSelectedCust(cust); setSelectedGroup(null); setCustEditing(false); setCustReparent(false); }
  };

  const startCustEdit = () => {
    if (!selectedCust) return;
    setEditCustParent(selectedCust.parentId || '');
    setEditCustType(selectedCust.type || '');
    setCustEditing(true);
  };

  const handleCustSave = async () => {
    if (!selectedCust) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      const newPar = editCustParent || null;
      if (newPar !== selectedCust.parentId) body.parent_id = newPar;
      if (editCustType !== (selectedCust.type || '')) body.customer_type = editCustType || null;
      if (Object.keys(body).length === 0) { setCustEditing(false); setSaving(false); return; }
      const res = await fetch(`/api/customers/${selectedCust.id}`, { method: 'PUT', headers: hdrs(), body: JSON.stringify(body) });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || 'Save failed'); }
      setSnack({ msg: `${selectedCust.name} updated`, severity: 'success' });
      setCustEditing(false); setSelectedCust(null); await fetchData();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setSaving(false); }
  };

  const parentCust = selectedCust?.parentId ? allCusts.find(c => c.id === selectedCust.parentId) : null;
  const childCusts = selectedCust ? allCusts.filter(c => c.parentId === selectedCust.id) : [];
  const drawerOpen = !!selectedCust || !!selectedGroup || custReparent;

  if (loading) return <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>;

  const custTreeData = customerToEcharts(customers, brand.hierarchyRoots.customerTree, brand.palette.primary);
  const chartOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item' as const,
      formatter: (params: { name: string; value: number; data: { itemStyle?: { color: string } } }) => {
        const name = params.name.replace(/\{[^}]*\}/g, '').trim();
        let html = `<strong>${name}</strong>`;
        if (params.value != null) html += `<br/>DQ Score: ${params.value}%`;
        const color = params.data?.itemStyle?.color;
        if (color) { const stage = Object.entries(stageColor).find(([, v]) => v === color)?.[0]; if (stage) html += `<br/>Stage: ${stage}`; }
        return html;
      },
      backgroundColor: isDark ? '#191A4A' : '#FFFFFF',
      borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(45,46,135,0.12)',
      textStyle: { color: isDark ? '#fff' : '#1A1A2E', fontSize: 12 },
    },
    series: [{
      type: 'tree', data: [custTreeData], layout: 'orthogonal', orient: 'LR',
      symbol: 'roundRect', symbolSize: [18, 18], initialTreeDepth: 3,
      animationDurationUpdate: 750, roam: true,
      label: { position: 'right', verticalAlign: 'middle', fontSize: 14, color: isDark ? '#fff' : '#1A1A2E' },
      leaves: { label: { position: 'right', fontSize: 13, color: isDark ? 'rgba(255,255,255,0.85)' : '#333' } },
      lineStyle: { color: isDark ? alpha('#fff', 0.12) : alpha('#2D2E87', 0.15), width: 1.5, curveness: 0.4 },
      emphasis: { focus: 'descendant' as const }, expandAndCollapse: true,
    }],
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="body2" color="text.secondary">
          {allCusts.length} entities · {parentChildPairs} group{parentChildPairs !== 1 ? 's' : ''} · click a node to {canEdit ? 'view/edit' : 'view'}
        </Typography>
        {canEdit && (
          <Button size="small" variant="outlined" startIcon={<PeopleIcon />} onClick={() => { setCustReparent(true); setSelectedCust(null); setSelectedGroup(null); setReparentCustId(''); setReparentTargetId(''); }}>Move customer</Button>
        )}
      </Box>

      <Card><CardContent>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1, gap: 1 }}>
          {['ACTIVE', 'VALIDATED', 'REVIEW', 'DRAFT'].map(s => (
            <Chip key={s} label={s} size="small" sx={{ fontSize: '0.6rem', bgcolor: alpha(stageColor[s], 0.15), color: stageColor[s] }} />
          ))}
        </Box>
        <ReactECharts option={chartOption} style={{ height: 500 }} opts={{ renderer: 'canvas' }} onEvents={{ click: handleCustClick }} />
      </CardContent></Card>

      <Drawer anchor="right" open={drawerOpen} onClose={() => { setSelectedCust(null); setCustEditing(false); setSelectedGroup(null); setCustReparent(false); }}
        PaperProps={{ sx: { width: { xs: '100%', md: 420 }, bgcolor: theme.palette.background.paper, p: 0 } }}>

        {selectedCust && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ p: 2.5, borderBottom: `1px solid ${dividerColor}` }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                {childCusts.length > 0 ? <PeopleIcon sx={{ color: '#5C6BC0' }} /> : <PersonIcon sx={{ color: stageColor[selectedCust.stage] || '#78909C' }} />}
                <StageChip stage={selectedCust.stage} />
                {selectedCust.type && <Chip label={selectedCust.type} size="small" variant="outlined" sx={{ fontSize: '0.6rem' }} />}
                <IconButton size="small" sx={{ ml: 'auto' }} onClick={() => { setSelectedCust(null); setCustEditing(false); }}><CloseIcon fontSize="small" /></IconButton>
              </Box>
              <Typography variant="h5" sx={{ fontWeight: 700 }}>{selectedCust.name}</Typography>
              {selectedCust.tradeName && <Typography variant="body2" sx={{ color: fgMuted, mt: 0.3 }}>{selectedCust.tradeName}</Typography>}
            </Box>
            <Box sx={{ flex: 1, overflow: 'auto', p: 2.5 }}>
              {custEditing ? (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <FormControl size="small" fullWidth><InputLabel>Customer Type</InputLabel><Select value={editCustType} label="Customer Type" onChange={e => setEditCustType(e.target.value)}>{CUSTOMER_TYPES.map(t => <MenuItem key={t} value={t}>{t}</MenuItem>)}</Select></FormControl>
                  <FormControl size="small" fullWidth><InputLabel>Parent Company</InputLabel><Select value={editCustParent} label="Parent Company" onChange={e => setEditCustParent(e.target.value)}><MenuItem value="">(No parent)</MenuItem>{rootCusts.filter(c => c.id !== selectedCust.id).map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</Select></FormControl>
                </Box>
              ) : (
                <>
                  <Box sx={{ mt: 1, mb: 2 }}>
                    {[['Country', selectedCust.country], ['Type', selectedCust.type], ['Stage', selectedCust.stage], ['Parent', parentCust?.name || '(top level)']].map(([l, v]) => v && (
                      <Box key={l as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="body2" sx={{ color: fgMuted }}>{l}</Typography><Typography variant="body2" sx={{ fontWeight: 500 }}>{v}</Typography></Box>
                    ))}
                  </Box>
                  <Box sx={{ mb: 2 }}><DqScoreBar value={selectedCust.dqScore} label="DQ Score" /></Box>
                  {childCusts.length > 0 && (
                    <><Typography variant="overline" sx={{ color: fgMuted }}>Subsidiaries ({childCusts.length})</Typography><Box sx={{ mt: 1 }}>
                      {childCusts.map(c => (
                        <Box key={c.id} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}`, cursor: 'pointer', '&:hover': { bgcolor: alpha(fgMuted, 0.04) } }} onClick={() => { setSelectedCust(c); setCustEditing(false); }}>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><PersonIcon sx={{ fontSize: 16, color: stageColor[c.stage] || '#78909C' }} /><Typography variant="body2">{c.name}</Typography></Box>
                          <Chip label={c.country || ''} size="small" sx={{ fontSize: '0.6rem', height: 20 }} />
                        </Box>
                      ))}
                    </Box></>
                  )}
                </>
              )}
            </Box>
            <Box sx={{ p: 2, borderTop: `1px solid ${dividerColor}`, display: 'flex', gap: 1 }}>
              {custEditing ? (<><Button onClick={() => setCustEditing(false)} disabled={saving}>Cancel</Button><Button variant="contained" startIcon={saving ? <CircularProgress size={14} /> : <SaveIcon />} onClick={handleCustSave} disabled={saving} sx={{ ml: 'auto' }}>Save</Button></>) : canEdit ? (<Button variant="contained" size="small" onClick={startCustEdit} sx={{ ml: 'auto' }}>Edit</Button>) : null}
            </Box>
          </Box>
        )}

        {selectedGroup && !selectedCust && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ p: 2.5, borderBottom: `1px solid ${dividerColor}` }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}><PeopleIcon sx={{ color: '#5C6BC0' }} /><Chip label="Customer Group" size="small" /><IconButton size="small" sx={{ ml: 'auto' }} onClick={() => setSelectedGroup(null)}><CloseIcon fontSize="small" /></IconButton></Box>
              <Typography variant="h5" sx={{ fontWeight: 700 }}>{selectedGroup.replace('_', ' ')}</Typography>
            </Box>
            <Box sx={{ flex: 1, overflow: 'auto', p: 2.5 }}>
              {allCusts.filter(c => c.type === selectedGroup).map(c => (
                <Box key={c.id} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 0.75, borderBottom: `1px solid ${dividerColor}`, cursor: 'pointer', '&:hover': { bgcolor: alpha(fgMuted, 0.04) } }}
                  onClick={() => { setSelectedCust(c); setSelectedGroup(null); setCustEditing(false); }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><PersonIcon sx={{ fontSize: 16, color: stageColor[c.stage] || '#78909C' }} /><Typography variant="body2">{c.name}</Typography></Box>
                  <Box sx={{ display: 'flex', gap: 0.5 }}><Chip label={c.country || ''} size="small" sx={{ fontSize: '0.6rem', height: 20 }} /><StageChip stage={c.stage} /></Box>
                </Box>
              ))}
            </Box>
          </Box>
        )}

        {custReparent && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ p: 2.5, borderBottom: `1px solid ${dividerColor}`, display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <PeopleIcon sx={{ color: '#FFA726' }} /><Typography variant="h6" sx={{ fontSize: '1rem' }}>Move customer</Typography>
              <IconButton size="small" sx={{ ml: 'auto' }} onClick={() => setCustReparent(false)}><CloseIcon fontSize="small" /></IconButton>
            </Box>
            <Box sx={{ flex: 1, p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <FormControl size="small" fullWidth><InputLabel>Customer to move</InputLabel><Select value={reparentCustId} label="Customer to move" onChange={e => setReparentCustId(e.target.value)}>{allCusts.map(c => <MenuItem key={c.id} value={c.id}>{c.name} ({c.country})</MenuItem>)}</Select></FormControl>
              <FormControl size="small" fullWidth><InputLabel>New parent</InputLabel><Select value={reparentTargetId} label="New parent" onChange={e => setReparentTargetId(e.target.value)}><MenuItem value="">(No parent)</MenuItem>{allCusts.filter(c => c.id !== reparentCustId).map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</Select></FormControl>
            </Box>
            <Box sx={{ p: 2, borderTop: `1px solid ${dividerColor}`, display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
              <Button onClick={() => setCustReparent(false)}>Cancel</Button>
              <Button variant="contained" disabled={!reparentCustId || saving} startIcon={saving ? <CircularProgress size={14} /> : <SaveIcon />} onClick={async () => {
                setSaving(true);
                try {
                  const res = await fetch(`/api/customers/${reparentCustId}`, { method: 'PUT', headers: hdrs(), body: JSON.stringify({ parent_id: reparentTargetId || null }) });
                  if (!res.ok) throw new Error((await res.json()).error || 'Failed');
                  setSnack({ msg: 'Customer moved', severity: 'success' }); setCustReparent(false); await fetchData();
                } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
                finally { setSaving(false); }
              }}>Move</Button>
            </Box>
          </Box>
        )}
      </Drawer>

      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}><Alert severity={snack?.severity ?? 'success'} onClose={() => setSnack(null)} variant="filled">{snack?.msg}</Alert></Snackbar>
    </Box>
  );
}
