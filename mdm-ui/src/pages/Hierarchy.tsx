import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Box, Typography, Tabs, Tab, Card, CardContent, alpha, CircularProgress, Chip, useTheme,
  Drawer, TextField, Button, IconButton, Tooltip, FormControl, InputLabel, Select, MenuItem,
  Switch, FormControlLabel, Snackbar, Alert,
} from '@mui/material';
import ReactECharts from 'echarts-for-react';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import CloseIcon from '@mui/icons-material/Close';
import CategoryIcon from '@mui/icons-material/Category';
import FolderIcon from '@mui/icons-material/Folder';
import PeopleIcon from '@mui/icons-material/People';
import PersonIcon from '@mui/icons-material/Person';
import { useUser } from '../context/UserContext';
import { getCurrentUserEmail } from '../context/UserContext';
import StageChip from '../components/StageChip';
import DqScoreBar from '../components/DqScoreBar';
import { useBrand } from '../config/BrandContext';

type FlatCategory = { id: number; code: string; name: string; parent_id: number | null; level: number; is_active: boolean; productCount: number };
type CategoryNode = { id: number; code: string; name: string; level: number; productCount: number; children: CategoryNode[] };
type CustomerNode = { id: string; name: string; tradeName: string | null; country: string | null; type: string | null; stage: string; dqScore: number | null; parentId: string | null; children: CustomerNode[] };

function categoryToEcharts(nodes: CategoryNode[], rootName: string, rootColor: string): unknown {
  return {
    name: rootName,
    itemStyle: { color: rootColor, borderColor: rootColor },
    children: nodes.map(n => ({
      name: n.name, value: n.productCount, _catId: n.id,
      itemStyle: { color: '#9AC31C', borderColor: '#7AA016' },
      children: n.children.map(c => ({
        name: c.name, value: c.productCount, _catId: c.id,
        itemStyle: { color: c.productCount > 0 ? '#66BB6A' : alpha('#78909C', 0.6), borderColor: c.productCount > 0 ? '#4CAF50' : '#78909C' },
      })),
    })),
  };
}

const stageColor: Record<string, string> = { ACTIVE: '#66BB6A', VALIDATED: '#9AC31C', REVIEW: '#FFA726', DRAFT: '#78909C', SUSPENDED: '#EF5350', ARCHIVED: '#9E9E9E' };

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
      name: type.replace('_', ' '),
      _groupType: type,
      itemStyle: { color: '#5C6BC0', borderColor: '#3F51B5' },
      label: { fontSize: 14, fontWeight: 'bold' },
      children: custs.map(convert),
    });
  });
  return { name: rootName, itemStyle: { color: rootColor, borderColor: rootColor }, children: topLevel };
}

const API = '/api/hierarchy';
const hdrs = () => ({ 'Content-Type': 'application/json', 'x-mdm-user': getCurrentUserEmail() });

function flattenCustomers(nodes: CustomerNode[]): CustomerNode[] {
  const result: CustomerNode[] = [];
  function walk(n: CustomerNode) { result.push(n); n.children.forEach(walk); }
  nodes.forEach(walk);
  return result;
}

const CUSTOMER_TYPES = ['ENTERPRISE', 'SMB', 'PROSPECT', 'PUBLIC_SECTOR'];

export default function Hierarchy() {
  const theme = useTheme();
  const isDark = theme.palette.mode === 'dark';
  const fgMuted = theme.palette.text.secondary;
  const dividerColor = theme.palette.divider;
  const { canEdit } = useUser();
  const brand = useBrand();

  const [tab, setTab] = useState(0);
  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [flatCats, setFlatCats] = useState<FlatCategory[]>([]);
  const [customers, setCustomers] = useState<CustomerNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'error' | 'info' } | null>(null);
  const [saving, setSaving] = useState(false);

  // Category panel state
  const [selectedCat, setSelectedCat] = useState<FlatCategory | null>(null);
  const [catEditing, setCatEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editCode, setEditCode] = useState('');
  const [editParent, setEditParent] = useState<string>('');
  const [editActive, setEditActive] = useState(true);
  const [catCreating, setCatCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newParent, setNewParent] = useState<string>('');

  // Customer panel state
  const [selectedCust, setSelectedCust] = useState<CustomerNode | null>(null);
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [custEditing, setCustEditing] = useState(false);
  const [editCustParent, setEditCustParent] = useState<string>('');
  const [editCustType, setEditCustType] = useState<string>('');
  const [custReparent, setCustReparent] = useState(false);
  const [reparentCustId, setReparentCustId] = useState<string>('');
  const [reparentTargetId, setReparentTargetId] = useState<string>('');

  const catChartRef = useRef<ReactECharts>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [catRes, flatRes, custRes] = await Promise.all([
        fetch(`${API}/product-categories`).then(r => r.json()),
        fetch(`${API}/product-categories/flat`).then(r => r.json()),
        fetch(`${API}/customers`).then(r => r.json()),
      ]);
      setCategories(catRes);
      setFlatCats(flatRes);
      setCustomers(custRes);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  // --- Category handlers ---
  const handleCatClick = (params: { data?: { _catId?: number } }) => {
    const catId = params.data?._catId;
    if (!catId) return;
    const cat = flatCats.find(c => c.id === catId);
    if (cat) { setSelectedCat(cat); setCatEditing(false); setCatCreating(false); setSelectedCust(null); }
  };

  const startCatEdit = () => {
    if (!selectedCat) return;
    setEditName(selectedCat.name); setEditCode(selectedCat.code);
    setEditParent(selectedCat.parent_id != null ? String(selectedCat.parent_id) : '');
    setEditActive(selectedCat.is_active); setCatEditing(true);
  };

  const handleCatSave = async () => {
    if (!selectedCat) return;
    setSaving(true);
    try {
      const body: Record<string, unknown> = {};
      if (editName !== selectedCat.name) body.name = editName;
      if (editCode !== selectedCat.code) body.code = editCode;
      const np = editParent ? parseInt(editParent) : null;
      if (np !== selectedCat.parent_id) body.parent_id = np;
      if (editActive !== selectedCat.is_active) body.is_active = editActive;
      if (Object.keys(body).length === 0) { setCatEditing(false); setSaving(false); return; }
      const res = await fetch(`${API}/product-categories/${selectedCat.id}`, { method: 'PUT', headers: hdrs(), body: JSON.stringify(body) });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || 'Save failed'); }
      setSnack({ msg: `${editName} updated`, severity: 'success' });
      setCatEditing(false); setSelectedCat(null); await fetchData();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setSaving(false); }
  };

  const handleCatDelete = async () => {
    if (!selectedCat) return;
    if (!window.confirm(`Delete "${selectedCat.name}"?\nFails if products or sub-categories are assigned.`)) return;
    setSaving(true);
    try {
      const res = await fetch(`${API}/product-categories/${selectedCat.id}`, { method: 'DELETE', headers: hdrs() });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || 'Delete failed'); }
      setSnack({ msg: `${selectedCat.name} deleted`, severity: 'success' });
      setSelectedCat(null); await fetchData();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setSaving(false); }
  };

  const handleCatCreate = async () => {
    if (!newName.trim() || !newCode.trim()) { setSnack({ msg: 'Code and name are required', severity: 'error' }); return; }
    setSaving(true);
    try {
      const res = await fetch(`${API}/product-categories`, { method: 'POST', headers: hdrs(), body: JSON.stringify({ code: newCode.toUpperCase(), name: newName, parent_id: newParent ? parseInt(newParent) : null }) });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || 'Create failed'); }
      setSnack({ msg: `${newName} created`, severity: 'success' });
      setCatCreating(false); setNewName(''); setNewCode(''); setNewParent(''); await fetchData();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setSaving(false); }
  };

  // --- Customer handlers ---
  const allCusts = flattenCustomers(customers);

  const handleCustClick = (params: { data?: { _custId?: string; _groupType?: string } }) => {
    if (params.data?._groupType) {
      setSelectedGroup(params.data._groupType);
      setSelectedCust(null); setCustEditing(false); setSelectedCat(null); setCatCreating(false); setCustReparent(false);
      return;
    }
    const custId = params.data?._custId;
    if (!custId) return;
    const cust = allCusts.find(c => c.id === custId);
    if (cust) { setSelectedCust(cust); setSelectedGroup(null); setCustEditing(false); setSelectedCat(null); setCatCreating(false); setCustReparent(false); }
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

  if (loading) return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 10 }}><CircularProgress /></Box>;

  const catTreeData = categoryToEcharts(categories, brand.hierarchyRoots.productCatalog, brand.palette.primary);
  const custTreeData = customerToEcharts(customers, brand.hierarchyRoots.customerTree, brand.palette.primary);
  const rootCats = flatCats.filter(c => c.level === 0);
  const rootCusts = allCusts.filter(c => !c.parentId);

  const categoryChartOption = {
    backgroundColor: 'transparent',
    tooltip: {
      trigger: 'item' as const,
      formatter: (params: { name: string; value: number }) =>
        `<strong>${params.name}</strong>${params.value ? `<br/>${params.value} product${params.value > 1 ? 's' : ''}` : '<br/><em>No products yet</em>'}`,
      backgroundColor: isDark ? '#191A4A' : '#FFFFFF',
      borderColor: isDark ? 'rgba(255,255,255,0.1)' : 'rgba(45,46,135,0.12)',
      textStyle: { color: isDark ? '#fff' : '#1A1A2E', fontSize: 12 },
    },
    series: [{
      type: 'tree', data: [catTreeData], layout: 'orthogonal', orient: 'LR',
      symbol: 'roundRect', symbolSize: [18, 18], initialTreeDepth: 3,
      animationDurationUpdate: 750, roam: true,
      label: {
        position: 'right', verticalAlign: 'middle', fontSize: 14, color: isDark ? '#fff' : '#1A1A2E',
        formatter: (p: { name: string; value: number }) => p.value > 0 ? `${p.name}  {count|${p.value}}` : p.name,
        rich: { count: { fontSize: 12, color: '#66BB6A', backgroundColor: 'rgba(102,187,106,0.12)', padding: [2, 6], borderRadius: 8 } },
      },
      leaves: { label: { position: 'right', fontSize: 13, color: isDark ? 'rgba(255,255,255,0.8)' : '#333' } },
      lineStyle: { color: isDark ? alpha('#fff', 0.12) : alpha('#2D2E87', 0.15), width: 1.5, curveness: 0.4 },
      emphasis: { focus: 'descendant' as const }, expandAndCollapse: true,
    }],
  };

  const customerChartOption = {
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

  const totalProducts = categories.reduce((s, c) => s + c.productCount + c.children.reduce((s2, cc) => s2 + cc.productCount, 0), 0);
  const parentChildPairs = customers.filter(c => c.children.length > 0).length;
  const childCats = selectedCat ? flatCats.filter(c => c.parent_id === selectedCat.id) : [];
  const parentCatName = selectedCat?.parent_id ? flatCats.find(c => c.id === selectedCat.parent_id)?.name : null;
  const parentCust = selectedCust?.parentId ? allCusts.find(c => c.id === selectedCust.parentId) : null;
  const childCusts = selectedCust ? allCusts.filter(c => c.parentId === selectedCust.id) : [];

  const drawerOpen = !!selectedCat || catCreating || !!selectedCust || !!selectedGroup || custReparent;

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Box>
          <Typography variant="h4" gutterBottom>Hierarchy Management</Typography>
          <Typography variant="subtitle1">Product taxonomy & customer corporate structures</Typography>
        </Box>
        {tab === 0 && canEdit && (
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setCatCreating(true); setSelectedCat(null); setSelectedCust(null); setSelectedGroup(null); }}>New Category</Button>
        )}
        {tab === 1 && canEdit && (
          <Button variant="contained" startIcon={<PeopleIcon />} onClick={() => { setCustReparent(true); setSelectedCust(null); setSelectedGroup(null); setSelectedCat(null); setReparentCustId(''); setReparentTargetId(''); }}>Move Customer</Button>
        )}
      </Box>

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 3, '& .MuiTab-root': { textTransform: 'none' } }}>
        <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Product Taxonomy <Chip label={`${categories.length} roots · ${categories.reduce((s, c) => s + c.children.length, 0)} sub`} size="small" sx={{ fontSize: '0.65rem' }} /></Box>} />
        <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Customer Hierarchy <Chip label={`${customers.length} entities · ${parentChildPairs} group${parentChildPairs !== 1 ? 's' : ''}`} size="small" sx={{ fontSize: '0.65rem' }} /></Box>} />
      </Tabs>

      {tab === 0 && (
        <Card><CardContent>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
            <Typography variant="h6" sx={{ fontSize: '0.95rem' }}>Product Category Tree</Typography>
            <Typography variant="caption" sx={{ color: fgMuted }}>{totalProducts} products classified · click a node to {canEdit ? 'view/edit' : 'view'}</Typography>
          </Box>
          <ReactECharts ref={catChartRef} option={categoryChartOption} style={{ height: 600 }} opts={{ renderer: 'canvas' }} onEvents={{ click: handleCatClick }} />
        </CardContent></Card>
      )}

      {tab === 1 && (
        <Card><CardContent>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
            <Typography variant="h6" sx={{ fontSize: '0.95rem' }}>Customer Corporate Structure</Typography>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
              <Typography variant="caption" sx={{ color: fgMuted, mr: 1 }}>Click a node to {canEdit ? 'view/edit' : 'view'} · Stage:</Typography>
              {['ACTIVE', 'VALIDATED', 'REVIEW', 'DRAFT'].map(s => (
                <Chip key={s} label={s} size="small" sx={{ fontSize: '0.6rem', bgcolor: alpha(stageColor[s], 0.15), color: stageColor[s] }} />
              ))}
            </Box>
          </Box>
          <ReactECharts option={customerChartOption} style={{ height: 600 }} opts={{ renderer: 'canvas' }} onEvents={{ click: handleCustClick }} />
        </CardContent></Card>
      )}

      {/* Shared Drawer */}
      <Drawer anchor="right" open={drawerOpen} onClose={() => { setSelectedCat(null); setCatEditing(false); setCatCreating(false); setSelectedCust(null); setCustEditing(false); setSelectedGroup(null); setCustReparent(false); }}
        PaperProps={{ sx: { width: { xs: '100%', md: 420 }, bgcolor: theme.palette.background.paper, p: 0 } }}>

        {/* === Category Create === */}
        {catCreating && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ p: 2.5, borderBottom: `1px solid ${dividerColor}`, display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <AddIcon sx={{ color: '#9AC31C' }} />
              <Typography variant="h6" sx={{ fontSize: '1rem' }}>New Category</Typography>
              <IconButton size="small" sx={{ ml: 'auto' }} onClick={() => setCatCreating(false)}><CloseIcon fontSize="small" /></IconButton>
            </Box>
            <Box sx={{ flex: 1, p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <TextField size="small" label="Code" value={newCode} onChange={e => setNewCode(e.target.value.toUpperCase())} fullWidth placeholder="e.g. TECH_MONITOR" />
              <TextField size="small" label="Name" value={newName} onChange={e => setNewName(e.target.value)} fullWidth placeholder="e.g. Monitors & Displays" />
              <FormControl size="small" fullWidth><InputLabel>Parent Category</InputLabel><Select value={newParent} label="Parent Category" onChange={e => setNewParent(e.target.value)}><MenuItem value="">(Root level)</MenuItem>{rootCats.map(c => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)}</Select></FormControl>
            </Box>
            <Box sx={{ p: 2, borderTop: `1px solid ${dividerColor}`, display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
              <Button onClick={() => setCatCreating(false)}>Cancel</Button>
              <Button variant="contained" startIcon={saving ? <CircularProgress size={14} /> : <AddIcon />} onClick={handleCatCreate} disabled={saving}>Create</Button>
            </Box>
          </Box>
        )}

        {/* === Category Detail === */}
        {selectedCat && !catCreating && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ p: 2.5, borderBottom: `1px solid ${dividerColor}` }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                {selectedCat.level === 0 ? <FolderIcon sx={{ color: '#9AC31C' }} /> : <CategoryIcon sx={{ color: '#66BB6A' }} />}
                <Chip label={selectedCat.level === 0 ? 'Root' : 'Sub-category'} size="small" sx={{ fontSize: '0.65rem' }} />
                {!selectedCat.is_active && <Chip label="INACTIVE" size="small" color="error" sx={{ fontSize: '0.6rem' }} />}
                <IconButton size="small" sx={{ ml: 'auto' }} onClick={() => { setSelectedCat(null); setCatEditing(false); }}><CloseIcon fontSize="small" /></IconButton>
              </Box>
              <Typography variant="h5" sx={{ fontWeight: 700 }}>{selectedCat.name}</Typography>
              <Typography variant="caption" sx={{ color: fgMuted }}>Code: {selectedCat.code}</Typography>
            </Box>
            <Box sx={{ flex: 1, overflow: 'auto', p: 2.5 }}>
              {catEditing ? (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <TextField size="small" label="Name" value={editName} onChange={e => setEditName(e.target.value)} fullWidth />
                  <TextField size="small" label="Code" value={editCode} onChange={e => setEditCode(e.target.value.toUpperCase())} fullWidth />
                  <FormControl size="small" fullWidth><InputLabel>Parent</InputLabel><Select value={editParent} label="Parent" onChange={e => setEditParent(e.target.value)}><MenuItem value="">(Root level)</MenuItem>{rootCats.filter(c => c.id !== selectedCat.id).map(c => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)}</Select></FormControl>
                  <FormControlLabel control={<Switch checked={editActive} onChange={e => setEditActive(e.target.checked)} />} label="Active" />
                </Box>
              ) : (
                <>
                  <Typography variant="overline" sx={{ color: fgMuted }}>Details</Typography>
                  <Box sx={{ mt: 1, mb: 2 }}>
                    {[['Code', selectedCat.code], ['Level', selectedCat.level === 0 ? 'Root (Level 0)' : 'Sub-category (Level 1)'], ['Parent', parentCatName || '(root)'], ['Products', `${selectedCat.productCount} assigned`], ['Status', selectedCat.is_active ? 'Active' : 'Inactive']].map(([l, v]) => (
                      <Box key={l as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="body2" sx={{ color: fgMuted }}>{l}</Typography><Typography variant="body2" sx={{ fontWeight: 500 }}>{v}</Typography></Box>
                    ))}
                  </Box>
                  {childCats.length > 0 && (<><Typography variant="overline" sx={{ color: fgMuted }}>Sub-categories ({childCats.length})</Typography><Box sx={{ mt: 1, mb: 2 }}>{childCats.map(c => (<Box key={c.id} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}`, cursor: 'pointer', '&:hover': { bgcolor: alpha(fgMuted, 0.04) } }} onClick={() => { setSelectedCat(c); setCatEditing(false); }}><Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CategoryIcon sx={{ fontSize: 16, color: fgMuted }} /><Typography variant="body2">{c.name}</Typography></Box><Chip label={`${c.productCount}`} size="small" sx={{ fontSize: '0.65rem', height: 20 }} /></Box>))}</Box></>)}
                </>
              )}
            </Box>
            <Box sx={{ p: 2, borderTop: `1px solid ${dividerColor}`, display: 'flex', gap: 1 }}>
              {catEditing ? (<><Button onClick={() => setCatEditing(false)} disabled={saving}>Cancel</Button><Button variant="contained" startIcon={saving ? <CircularProgress size={14} /> : <SaveIcon />} onClick={handleCatSave} disabled={saving} sx={{ ml: 'auto' }}>Save</Button></>) : canEdit ? (<><Tooltip title={selectedCat.productCount > 0 || childCats.length > 0 ? 'Has products or sub-categories' : 'Delete'}><span><Button color="error" size="small" startIcon={<DeleteIcon />} onClick={handleCatDelete} disabled={saving || selectedCat.productCount > 0 || childCats.length > 0}>Delete</Button></span></Tooltip><Button variant="contained" size="small" onClick={startCatEdit} sx={{ ml: 'auto' }}>Edit</Button></>) : null}
            </Box>
          </Box>
        )}

        {/* === Customer Detail === */}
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
                  <FormControl size="small" fullWidth><InputLabel>Parent Company</InputLabel><Select value={editCustParent} label="Parent Company" onChange={e => setEditCustParent(e.target.value)}><MenuItem value="">(No parent — top level)</MenuItem>{rootCusts.filter(c => c.id !== selectedCust.id).map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</Select></FormControl>
                  <Typography variant="caption" sx={{ color: fgMuted }}>Changing the parent company moves this entity in the corporate hierarchy tree.</Typography>
                </Box>
              ) : (
                <>
                  <Typography variant="overline" sx={{ color: fgMuted }}>Details</Typography>
                  <Box sx={{ mt: 1, mb: 2 }}>
                    {[['Country', selectedCust.country], ['Type', selectedCust.type], ['Stage', selectedCust.stage], ['Parent', parentCust?.name || '(top level)']].map(([l, v]) => v && (
                      <Box key={l as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="body2" sx={{ color: fgMuted }}>{l}</Typography><Typography variant="body2" sx={{ fontWeight: 500 }}>{v}</Typography></Box>
                    ))}
                  </Box>
                  <Box sx={{ mb: 2 }}><DqScoreBar value={selectedCust.dqScore} label="DQ Score" /></Box>
                  {childCusts.length > 0 && (
                    <><Typography variant="overline" sx={{ color: fgMuted }}>Subsidiaries ({childCusts.length})</Typography><Box sx={{ mt: 1, mb: 2 }}>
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

        {/* === Customer Group Panel === */}
        {selectedGroup && !selectedCust && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ p: 2.5, borderBottom: `1px solid ${dividerColor}` }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                <PeopleIcon sx={{ color: '#5C6BC0' }} />
                <Chip label="Customer Group" size="small" sx={{ fontSize: '0.65rem' }} />
                <IconButton size="small" sx={{ ml: 'auto' }} onClick={() => setSelectedGroup(null)}><CloseIcon fontSize="small" /></IconButton>
              </Box>
              <Typography variant="h5" sx={{ fontWeight: 700 }}>{selectedGroup.replace('_', ' ')}</Typography>
            </Box>
            <Box sx={{ flex: 1, overflow: 'auto', p: 2.5 }}>
              <Typography variant="overline" sx={{ color: fgMuted }}>Members ({allCusts.filter(c => c.type === selectedGroup).length})</Typography>
              <Box sx={{ mt: 1 }}>
                {allCusts.filter(c => c.type === selectedGroup).map(c => (
                  <Box key={c.id} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', py: 0.75, borderBottom: `1px solid ${dividerColor}`, cursor: 'pointer', '&:hover': { bgcolor: alpha(fgMuted, 0.04) } }}
                    onClick={() => { setSelectedCust(c); setSelectedGroup(null); setCustEditing(false); }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <PersonIcon sx={{ fontSize: 16, color: stageColor[c.stage] || '#78909C' }} />
                      <Box>
                        <Typography variant="body2">{c.name}</Typography>
                        {c.children.length > 0 && <Typography variant="caption" sx={{ color: fgMuted }}>{c.children.length} subsidiar{c.children.length > 1 ? 'ies' : 'y'}</Typography>}
                      </Box>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
                      <Chip label={c.country || ''} size="small" sx={{ fontSize: '0.6rem', height: 20 }} />
                      <StageChip stage={c.stage} />
                    </Box>
                  </Box>
                ))}
              </Box>
            </Box>
          </Box>
        )}

        {/* === Reparent Panel === */}
        {custReparent && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ p: 2.5, borderBottom: `1px solid ${dividerColor}`, display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <PeopleIcon sx={{ color: '#FFA726' }} />
              <Typography variant="h6" sx={{ fontSize: '1rem' }}>Move Customer</Typography>
              <IconButton size="small" sx={{ ml: 'auto' }} onClick={() => setCustReparent(false)}><CloseIcon fontSize="small" /></IconButton>
            </Box>
            <Box sx={{ flex: 1, p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <FormControl size="small" fullWidth>
                <InputLabel>Customer to move</InputLabel>
                <Select value={reparentCustId} label="Customer to move" onChange={e => setReparentCustId(e.target.value)}>
                  {allCusts.map(c => <MenuItem key={c.id} value={c.id}>{c.name} ({c.country})</MenuItem>)}
                </Select>
              </FormControl>
              <FormControl size="small" fullWidth>
                <InputLabel>New parent</InputLabel>
                <Select value={reparentTargetId} label="New parent" onChange={e => setReparentTargetId(e.target.value)}>
                  <MenuItem value="">(No parent — top level)</MenuItem>
                  {allCusts.filter(c => c.id !== reparentCustId).map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
                </Select>
              </FormControl>
              <Typography variant="caption" sx={{ color: fgMuted }}>This changes the parent-child relationship in the corporate hierarchy.</Typography>
            </Box>
            <Box sx={{ p: 2, borderTop: `1px solid ${dividerColor}`, display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
              <Button onClick={() => setCustReparent(false)}>Cancel</Button>
              <Button variant="contained" disabled={!reparentCustId || saving} startIcon={saving ? <CircularProgress size={14} /> : <SaveIcon />} onClick={async () => {
                setSaving(true);
                try {
                  const res = await fetch(`/api/customers/${reparentCustId}`, { method: 'PUT', headers: hdrs(), body: JSON.stringify({ parent_id: reparentTargetId || null }) });
                  if (!res.ok) { const e = await res.json(); throw new Error(e.error || 'Failed'); }
                  setSnack({ msg: 'Customer moved', severity: 'success' });
                  setCustReparent(false); setReparentCustId(''); setReparentTargetId(''); await fetchData();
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
