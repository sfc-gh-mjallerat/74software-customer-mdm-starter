import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Box, Typography, Card, CardContent, alpha, CircularProgress, Chip, useTheme,
  Drawer, TextField, Button, IconButton, FormControl, InputLabel, Select, MenuItem,
  Switch, FormControlLabel, Tooltip, Snackbar, Alert,
} from '@mui/material';
import ReactECharts from 'echarts-for-react';
import AddIcon from '@mui/icons-material/Add';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import CloseIcon from '@mui/icons-material/Close';
import CategoryIcon from '@mui/icons-material/Category';
import FolderIcon from '@mui/icons-material/Folder';
import { useUser, getCurrentUserEmail } from '../context/UserContext';
import { useBrand } from '../config/BrandContext';

type FlatCategory = { id: number; code: string; name: string; parent_id: number | null; level: number; is_active: boolean; productCount: number };
type CategoryNode = { id: number; code: string; name: string; level: number; productCount: number; children: CategoryNode[] };

const API = '/api/hierarchy';
const hdrs = () => ({ 'Content-Type': 'application/json', 'x-mdm-user': getCurrentUserEmail() });

function categoryToEcharts(nodes: CategoryNode[], rootName: string, rootColor: string, secondaryColor: string): unknown {
  return {
    name: rootName,
    itemStyle: { color: rootColor, borderColor: rootColor },
    children: nodes.map(n => ({
      name: n.name, value: n.productCount, _catId: n.id,
      itemStyle: { color: secondaryColor, borderColor: secondaryColor },
      children: n.children.map(c => ({
        name: c.name, value: c.productCount, _catId: c.id,
        itemStyle: { color: c.productCount > 0 ? '#66BB6A' : alpha('#78909C', 0.6), borderColor: c.productCount > 0 ? '#4CAF50' : '#78909C' },
      })),
    })),
  };
}

export default function ProductHierarchy() {
  const theme = useTheme();
  const brand = useBrand();
  const isDark = theme.palette.mode === 'dark';
  const fgMuted = theme.palette.text.secondary;
  const dividerColor = theme.palette.divider;
  const { canEdit } = useUser();

  const [categories, setCategories] = useState<CategoryNode[]>([]);
  const [flatCats, setFlatCats] = useState<FlatCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'error' | 'info' } | null>(null);
  const [saving, setSaving] = useState(false);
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
  const chartRef = useRef<ReactECharts>(null);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [catRes, flatRes] = await Promise.all([
        fetch(`${API}/product-categories`).then(r => r.json()),
        fetch(`${API}/product-categories/flat`).then(r => r.json()),
      ]);
      setCategories(catRes); setFlatCats(flatRes);
    } catch (e) { console.error(e); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { fetchData(); }, [fetchData]);

  const rootCats = flatCats.filter(c => c.level === 0);
  const totalProducts = categories.reduce((s, c) => s + c.productCount + c.children.reduce((s2, cc) => s2 + cc.productCount, 0), 0);

  const handleCatClick = (params: { data?: { _catId?: number } }) => {
    const catId = params.data?._catId;
    if (!catId) return;
    const cat = flatCats.find(c => c.id === catId);
    if (cat) { setSelectedCat(cat); setCatEditing(false); setCatCreating(false); }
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
      if (!res.ok) throw new Error((await res.json()).error || 'Save failed');
      setSnack({ msg: `${editName} updated`, severity: 'success' });
      setCatEditing(false); setSelectedCat(null); await fetchData();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setSaving(false); }
  };

  const handleCatDelete = async () => {
    if (!selectedCat) return;
    if (!window.confirm(`Delete "${selectedCat.name}"?`)) return;
    setSaving(true);
    try {
      const res = await fetch(`${API}/product-categories/${selectedCat.id}`, { method: 'DELETE', headers: hdrs() });
      if (!res.ok) throw new Error((await res.json()).error || 'Delete failed');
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
      if (!res.ok) throw new Error((await res.json()).error || 'Create failed');
      setSnack({ msg: `${newName} created`, severity: 'success' });
      setCatCreating(false); setNewName(''); setNewCode(''); setNewParent(''); await fetchData();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setSaving(false); }
  };

  const childCats = selectedCat ? flatCats.filter(c => c.parent_id === selectedCat.id) : [];
  const parentCatName = selectedCat?.parent_id ? flatCats.find(c => c.id === selectedCat.parent_id)?.name : null;
  const drawerOpen = !!selectedCat || catCreating;

  if (loading) return <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}><CircularProgress /></Box>;

  const catTreeData = categoryToEcharts(categories, brand.hierarchyRoots.productCatalog, brand.palette.primary, brand.palette.secondary);
  const chartOption = {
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

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="body2" color="text.secondary">
          {categories.length} root categories · {totalProducts} products classified · click a node to {canEdit ? 'view/edit' : 'view'}
        </Typography>
        {canEdit && (
          <Button size="small" variant="outlined" startIcon={<AddIcon />} onClick={() => { setCatCreating(true); setSelectedCat(null); }}>New category</Button>
        )}
      </Box>

      <Card><CardContent>
        <ReactECharts ref={chartRef} option={chartOption} style={{ height: 500 }} opts={{ renderer: 'canvas' }} onEvents={{ click: handleCatClick }} />
      </CardContent></Card>

      <Drawer anchor="right" open={drawerOpen} onClose={() => { setSelectedCat(null); setCatEditing(false); setCatCreating(false); }}
        PaperProps={{ sx: { width: { xs: '100%', md: 420 }, bgcolor: theme.palette.background.paper, p: 0 } }}>

        {catCreating && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ p: 2.5, borderBottom: `1px solid ${dividerColor}`, display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <AddIcon sx={{ color: '#9AC31C' }} /><Typography variant="h6" sx={{ fontSize: '1rem' }}>New category</Typography>
              <IconButton size="small" sx={{ ml: 'auto' }} onClick={() => setCatCreating(false)}><CloseIcon fontSize="small" /></IconButton>
            </Box>
            <Box sx={{ flex: 1, p: 2.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
              <TextField size="small" label="Code" value={newCode} onChange={e => setNewCode(e.target.value.toUpperCase())} fullWidth />
              <TextField size="small" label="Name" value={newName} onChange={e => setNewName(e.target.value)} fullWidth />
              <FormControl size="small" fullWidth><InputLabel>Parent</InputLabel><Select value={newParent} label="Parent" onChange={e => setNewParent(e.target.value)}><MenuItem value="">(Root level)</MenuItem>{rootCats.map(c => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)}</Select></FormControl>
            </Box>
            <Box sx={{ p: 2, borderTop: `1px solid ${dividerColor}`, display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
              <Button onClick={() => setCatCreating(false)}>Cancel</Button>
              <Button variant="contained" startIcon={saving ? <CircularProgress size={14} /> : <AddIcon />} onClick={handleCatCreate} disabled={saving}>Create</Button>
            </Box>
          </Box>
        )}

        {selectedCat && !catCreating && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ p: 2.5, borderBottom: `1px solid ${dividerColor}` }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
                {selectedCat.level === 0 ? <FolderIcon sx={{ color: '#9AC31C' }} /> : <CategoryIcon sx={{ color: '#66BB6A' }} />}
                <Chip label={selectedCat.level === 0 ? 'Root' : 'Sub-category'} size="small" />
                {!selectedCat.is_active && <Chip label="INACTIVE" size="small" color="error" />}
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
                  <FormControl size="small" fullWidth><InputLabel>Parent</InputLabel><Select value={editParent} label="Parent" onChange={e => setEditParent(e.target.value)}><MenuItem value="">(Root)</MenuItem>{rootCats.filter(c => c.id !== selectedCat.id).map(c => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)}</Select></FormControl>
                  <FormControlLabel control={<Switch checked={editActive} onChange={e => setEditActive(e.target.checked)} />} label="Active" />
                </Box>
              ) : (
                <>
                  <Box sx={{ mt: 1, mb: 2 }}>
                    {[['Code', selectedCat.code], ['Level', selectedCat.level === 0 ? 'Root' : 'Sub-category'], ['Parent', parentCatName || '(root)'], ['Products', `${selectedCat.productCount} assigned`], ['Status', selectedCat.is_active ? 'Active' : 'Inactive']].map(([l, v]) => (
                      <Box key={l as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="body2" sx={{ color: fgMuted }}>{l}</Typography><Typography variant="body2" sx={{ fontWeight: 500 }}>{v}</Typography></Box>
                    ))}
                  </Box>
                  {childCats.length > 0 && (<><Typography variant="overline" sx={{ color: fgMuted }}>Sub-categories ({childCats.length})</Typography><Box sx={{ mt: 1 }}>
                    {childCats.map(c => (
                      <Box key={c.id} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}`, cursor: 'pointer', '&:hover': { bgcolor: alpha(fgMuted, 0.04) } }} onClick={() => { setSelectedCat(c); setCatEditing(false); }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CategoryIcon sx={{ fontSize: 16, color: fgMuted }} /><Typography variant="body2">{c.name}</Typography></Box>
                        <Chip label={`${c.productCount}`} size="small" sx={{ fontSize: '0.65rem', height: 20 }} />
                      </Box>
                    ))}
                  </Box></>)}
                </>
              )}
            </Box>
            <Box sx={{ p: 2, borderTop: `1px solid ${dividerColor}`, display: 'flex', gap: 1 }}>
              {catEditing ? (<><Button onClick={() => setCatEditing(false)} disabled={saving}>Cancel</Button><Button variant="contained" startIcon={saving ? <CircularProgress size={14} /> : <SaveIcon />} onClick={handleCatSave} disabled={saving} sx={{ ml: 'auto' }}>Save</Button></>) : canEdit ? (<><Tooltip title={selectedCat.productCount > 0 || childCats.length > 0 ? 'Has products or sub-categories' : 'Delete'}><span><Button color="error" size="small" startIcon={<DeleteIcon />} onClick={handleCatDelete} disabled={saving || selectedCat.productCount > 0 || childCats.length > 0}>Delete</Button></span></Tooltip><Button variant="contained" size="small" onClick={startCatEdit} sx={{ ml: 'auto' }}>Edit</Button></>) : null}
            </Box>
          </Box>
        )}
      </Drawer>

      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}><Alert severity={snack?.severity ?? 'success'} onClose={() => setSnack(null)} variant="filled">{snack?.msg}</Alert></Snackbar>
    </Box>
  );
}
