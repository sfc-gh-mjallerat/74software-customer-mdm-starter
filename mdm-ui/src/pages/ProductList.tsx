import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Box, Typography, Card, CardContent, TextField, InputAdornment, Button,
  IconButton, Chip, Dialog, DialogTitle, DialogContent, DialogActions,
  Drawer, ListSubheader,
  alpha, Tooltip, MenuItem, Select, FormControl, InputLabel, Grid2 as Grid, useTheme,
  Snackbar, Alert, Popover, Slider, CircularProgress, Tabs, Tab,
} from '@mui/material';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import SearchIcon from '@mui/icons-material/Search';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import TranslateIcon from '@mui/icons-material/Translate';
import FilterListIcon from '@mui/icons-material/FilterList';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import ArchiveIcon from '@mui/icons-material/Archive';
import TranslateIcon2 from '@mui/icons-material/GTranslate';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import InventoryIcon from '@mui/icons-material/Inventory2';
import StageChip from '../components/StageChip';
import DqScoreBar from '../components/DqScoreBar';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import { productsApi, goldenApi, workflowApi } from '../api/client';
import ProductHierarchy from '../components/ProductHierarchy';
import type { GridRowSelectionModel } from '@mui/x-data-grid';
import type { Product } from '../types/models';
import { useUser } from '../context/UserContext';
import { useBrand } from '../config/BrandContext';
import PageHeader from '../components/common/PageHeader';
import PageIcon from '@mui/icons-material/Inventory2';

function parseProduct(p: Record<string, unknown>): Product {
  return { ...p, dq_score: p.dq_score != null ? parseFloat(String(p.dq_score)) : null, completeness: p.completeness != null ? parseFloat(String(p.completeness)) : null, list_price: p.list_price != null ? parseFloat(String(p.list_price)) : null, weight_kg: p.weight_kg != null ? parseFloat(String(p.weight_kg)) : null, translations: (p.translations as Record<string, Record<string, string>>) || {}, extended_attrs: (p.extended_attrs as Record<string, unknown>) || {} } as Product;
}

type EditableProduct = { name: string; sku: string; ean: string; brand: string; manufacturer: string; short_desc: string; long_desc: string; product_type: string; unit_of_measure: string; weight_kg: string; list_price: string; currency_code: string; esg_rating: string; category_id: string; primary_image: string; };
type CreateProduct = EditableProduct & { source_system: string; source_id: string };
type Errors = Partial<Record<keyof CreateProduct, string>>;

const EMPTY_CREATE: CreateProduct = { name: '', sku: '', ean: '', brand: '', manufacturer: '', short_desc: '', long_desc: '', product_type: '', unit_of_measure: '', weight_kg: '', list_price: '', currency_code: 'EUR', esg_rating: '', category_id: '', primary_image: '', source_system: '', source_id: '' };

function productToEditable(p: Product): EditableProduct {
  return { name: p.name || '', sku: p.sku || '', ean: p.ean || '', brand: p.brand || '', manufacturer: p.manufacturer || '', short_desc: p.short_desc || '', long_desc: p.long_desc || '', product_type: p.product_type || '', unit_of_measure: p.unit_of_measure || '', weight_kg: p.weight_kg != null ? String(p.weight_kg) : '', list_price: p.list_price != null ? String(p.list_price) : '', currency_code: p.currency_code || 'EUR', esg_rating: p.esg_rating || '', category_id: p.category_id != null ? String(p.category_id) : '', primary_image: p.primary_image || '' };
}

function similarity(a: string, b: string): number { const al = a.toLowerCase(), bl = b.toLowerCase(); if (al === bl) return 1; if (al.includes(bl) || bl.includes(al)) return 0.8; const wa = al.split(/\s+/), wb = bl.split(/\s+/); const c = wa.filter(w => wb.some(x => x.includes(w) || w.includes(x))); return c.length / Math.max(wa.length, wb.length); }

function exportCsv(products: Product[]) { const h = ['name','sku','ean','brand','manufacturer','lifecycle_stage','product_type','list_price','currency_code','esg_rating','dq_score','completeness']; const rows = products.map(p => h.map(k => { const v = p[k as keyof Product]; const s = v == null ? '' : String(v); return s.includes(',') ? `"${s}"` : s; }).join(',')); const csv = [h.join(','), ...rows].join('\n'); const blob = new Blob([csv], { type: 'text/csv' }); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `products_export_${new Date().toISOString().slice(0,10)}.csv`; a.click(); URL.revokeObjectURL(url); }

export default function ProductList() {
  const { canEdit, currentUser } = useUser();
  const brand = useBrand();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [editing, setEditing] = useState(false);
  const [editFields, setEditFields] = useState<EditableProduct | null>(null);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'error' | 'warning' | 'info' } | null>(null);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateProduct>({ ...EMPTY_CREATE });
  const [createErrors, setCreateErrors] = useState<Errors>({});
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null);
  const [brandFilter, setBrandFilter] = useState('ALL');
  const [esgFilter, setEsgFilter] = useState('ALL');
  const [priceRange, setPriceRange] = useState<number[]>([0, 1000]);
  const [pageTab, setPageTab] = useState(0);
  const [selectedIds, setSelectedIds] = useState<GridRowSelectionModel>([]);
  const [bulkStage, setBulkStage] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [categories, setCategories] = useState<{id: number; name: string; parentName: string | null}[]>([]);
  const theme = useTheme();
  const fg = theme.palette.text.primary;
  const fgMuted = theme.palette.text.secondary;
  const dividerColor = theme.palette.divider;

  const aiSuggestProduct = async () => {
    if (!createForm.name.trim()) { setSnack({ msg: 'Enter a product name first', severity: 'warning' }); return; }
    setSuggesting(true);
    try {
      const prompt = `You are an MDM data steward for ${brand.llmContext}.
Given this product name: "${createForm.name}"
${createForm.brand ? `Brand: ${createForm.brand}` : ''}
${createForm.product_type ? `Type: ${createForm.product_type}` : ''}

Suggest realistic values for the EMPTY fields below. Return ONLY a JSON object with field names as keys.
Fields: short_desc (max 100 chars), long_desc (max 300 chars), brand, manufacturer, product_type (STANDARD|SERVICE|BUNDLE|CUSTOM), unit_of_measure (EACH|REAM|BOX|SET|ROLL|BOTTLE), weight_kg (number), list_price (number in EUR), esg_rating (A|B|C|D|E).
Do NOT invent SKU or EAN numbers. Return ONLY JSON, no markdown.`;
      const res = await fetch('/api/ai/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) });
      const data = await res.json();
      const raw = String(data.completion || '{}');
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const suggestions = JSON.parse(jsonMatch[0]) as Record<string, string | number>;
        setCreateForm(prev => {
          const next = { ...prev };
          for (const [k, v] of Object.entries(suggestions)) {
            if (k in next && !next[k as keyof CreateProduct]?.toString().trim() && v != null) {
              (next as Record<string, string>)[k] = String(v);
            }
          }
          return next;
        });
        const count = Object.keys(suggestions).length;
        setSnack({ msg: `AI suggested ${count} field${count !== 1 ? 's' : ''} — review before saving`, severity: 'info' });
      }
    } catch (e) { setSnack({ msg: `AI error: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSuggesting(false); }
  };

  const fetchProducts = useCallback(async () => {
    try { setLoading(true); const data = await productsApi.list(); setProducts(data.map(p => parseProduct(p as unknown as Record<string, unknown>))); }
    catch (e) { setSnack({ msg: `Failed to load: ${(e as Error).message}`, severity: 'error' }); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { fetchProducts(); }, [fetchProducts]);
  useEffect(() => { fetch('/api/hierarchy/product-categories').then(r => r.json()).then((roots: {id: number; name: string; children: {id: number; name: string}[]}[]) => { const flat: {id: number; name: string; parentName: string | null}[] = []; roots.forEach(r => { flat.push({ id: r.id, name: r.name, parentName: null }); r.children.forEach(c => flat.push({ id: c.id, name: c.name, parentName: r.name })); }); setCategories(flat); }).catch(() => {}); }, []);

  const brands = useMemo(() => [...new Set(products.map(p => p.brand).filter(Boolean))].sort(), [products]);
  const duplicates = useMemo(() => { if (!createForm.name || createForm.name.length < 3) return []; return products.filter(p => similarity(p.name, createForm.name) >= 0.6).map(p => ({ id: p.id, name: p.name, sku: p.sku, score: Math.round(similarity(p.name, createForm.name) * 100) })).sort((a, b) => b.score - a.score).slice(0, 5); }, [createForm.name, products]);

  const filtered = products.filter((p) => {
    const ms = !search || p.name.toLowerCase().includes(search.toLowerCase()) || (p.sku?.toLowerCase().includes(search.toLowerCase())) || (p.ean?.includes(search));
    const mst = stageFilter === 'ALL' || p.lifecycle_stage === stageFilter;
    const mb = brandFilter === 'ALL' || p.brand === brandFilter;
    const me = esgFilter === 'ALL' || p.esg_rating === esgFilter;
    const mp = (p.list_price ?? 0) >= priceRange[0] && (p.list_price ?? 0) <= priceRange[1];
    return ms && mst && mb && me && mp;
  });
  const activeFilters = [brandFilter !== 'ALL', esgFilter !== 'ALL', priceRange[0] > 0 || priceRange[1] < 1000].filter(Boolean).length;

  const openView = (id: string) => { const p = products.find(x => x.id === id); if (p) { setSelectedProduct(p); setEditing(false); setEditFields(null); } };
  const openEdit = (id: string) => { const p = products.find(x => x.id === id); if (p) { setSelectedProduct(p); setEditFields(productToEditable(p)); setEditing(true); } };
  const pf = (field: keyof EditableProduct, value: string) => setEditFields(prev => prev ? { ...prev, [field]: value } : prev);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiChangedFields, setAiChangedFields] = useState<Set<string>>(new Set());

  const aiHighlight = { '& .MuiOutlinedInput-root': { bgcolor: alpha('#AB47BC', 0.08), borderColor: '#AB47BC' }, '& .MuiInputLabel-root': { color: '#AB47BC' } };
  const aiSx = (field: string) => aiChangedFields.has(field) ? aiHighlight : undefined;

  const handleRemediate = async () => {
    if (!selectedProduct) return;
    try {
      setAiLoading(true);
      const res = await fetch('/api/ai/remediate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entity_type: 'PRODUCT', entity_data: editing ? editFields : selectedProduct }) });
      const data = await res.json();
      if (data.suggestions && Object.keys(data.suggestions).length > 0) {
        const original = editing && editFields ? { ...editFields } : productToEditable(selectedProduct);
        const merged = { ...original };
        const changedKeys = new Set<string>();
        for (const [k, v] of Object.entries(data.suggestions)) {
          if (k in merged && String(v) !== (merged as Record<string, string>)[k]) {
            (merged as Record<string, string>)[k] = String(v);
            changedKeys.add(k);
          }
        }
        setEditFields(merged); setEditing(true); setAiChangedFields(changedKeys);
        setSnack({ msg: `AI suggested ${changedKeys.size} correction${changedKeys.size !== 1 ? 's' : ''} — highlighted fields updated, review and save`, severity: 'info' });
      } else { setSnack({ msg: 'AI found no corrections needed', severity: 'success' }); }
    } catch (e) { setSnack({ msg: `AI error: ${(e as Error).message}`, severity: 'error' }); }
    finally { setAiLoading(false); }
  };

  const handleTranslate = async (toLang: string) => {
    if (!selectedProduct) return;
    try {
      setAiLoading(true);
      const fields: Record<string, string> = {};
      if (selectedProduct.name) fields.name = selectedProduct.name;
      if (selectedProduct.short_desc) fields.short_desc = selectedProduct.short_desc;
      const res = await fetch('/api/ai/translate-batch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fields, from_lang: 'en', to_lang: toLang }) });
      const data = await res.json();
      if (data.translations) {
        const langCode = toLang;
        const existing = selectedProduct.translations || {};
        const updated = { ...existing, [langCode]: data.translations };
        await productsApi.update(selectedProduct.id, { translations: updated });
        setSelectedProduct({ ...selectedProduct, translations: updated });
        setSnack({ msg: `Translated to ${toLang.toUpperCase()} via Cortex AI`, severity: 'success' });
      }
    } catch (e) { setSnack({ msg: `Translate error: ${(e as Error).message}`, severity: 'error' }); }
    finally { setAiLoading(false); }
  };

  const handleDelete = async () => {
    if (!selectedProduct) return;
    if (!window.confirm(`Delete ${selectedProduct.name}?\n\nThis will soft-delete the record.`)) return;
    try {
      setSaving(true);
      await productsApi.delete(selectedProduct.id);
      setProducts(prev => prev.filter(p => p.id !== selectedProduct.id));
      setSelectedProduct(null); setEditing(false); setEditFields(null);
      setSnack({ msg: `${selectedProduct.name} deleted`, severity: 'warning' });
    } catch (e) { setSnack({ msg: `Delete failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };
  const handleDeactivate = async () => {
    if (!selectedProduct) return;
    if (!window.confirm(`Request deactivation for ${selectedProduct.name}?\n\nThis will create a workflow for review and approval.`)) return;
    try {
      setSaving(true);
      await workflowApi.create({ entity_type: 'PRODUCT', entity_id: selectedProduct.id, workflow_type: 'DEACTIVATION', priority: 'MEDIUM' });
      setSelectedProduct(null); setEditing(false); setEditFields(null);
      setSnack({ msg: `Deactivation workflow created for ${selectedProduct.name}`, severity: 'success' });
    } catch (e) { setSnack({ msg: `Deactivation failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };
  const pcf = (field: keyof CreateProduct, value: string) => { setCreateForm(prev => ({ ...prev, [field]: value })); setCreateErrors(prev => { const n = { ...prev }; delete n[field]; return n; }); };

  const handleSave = async () => {
    if (!selectedProduct || !editFields) return;
    if (!editFields.name.trim()) { setSnack({ msg: 'Name is required', severity: 'error' }); return; }
    try {
      setSaving(true);
      const body = { ...editFields, weight_kg: editFields.weight_kg ? parseFloat(editFields.weight_kg) : null, list_price: editFields.list_price ? parseFloat(editFields.list_price) : null, category_id: editFields.category_id ? parseInt(editFields.category_id) : null };
      const updated = parseProduct(await productsApi.update(selectedProduct.id, body) as unknown as Record<string, unknown>);
      setProducts(prev => prev.map(p => p.id === updated.id ? updated : p));
      setSelectedProduct(updated); setEditing(false); setEditFields(null);
      setSnack({ msg: `${updated.name} updated successfully`, severity: 'success' });
    } catch (e) { setSnack({ msg: `Save failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };

  const handleCreate = async () => {
    const errs: Errors = {};
    if (!createForm.name.trim()) errs.name = 'Name required';
    if (!createForm.source_system) errs.source_system = 'Required';
    if (!createForm.source_id.trim()) errs.source_id = 'Required';
    if (createForm.ean && !/^\d{13}$/.test(createForm.ean)) errs.ean = 'EAN must be 13 digits';
    setCreateErrors(errs);
    if (Object.keys(errs).length > 0) { setSnack({ msg: `${Object.keys(errs).length} validation error(s)`, severity: 'error' }); return; }
    if (duplicates.length > 0 && duplicates[0].score >= 80 && !window.confirm(`Potential duplicate:\n• ${duplicates[0].name} (${duplicates[0].score}% match)\n\nProceed?`)) return;
    try {
      setSaving(true);
      const body = { ...createForm, weight_kg: createForm.weight_kg ? parseFloat(createForm.weight_kg) : null, list_price: createForm.list_price ? parseFloat(createForm.list_price) : null, category_id: createForm.category_id ? parseInt(createForm.category_id) : null, hazardous: false, extended_attrs: {}, translations: {} };
      const created = parseProduct(await productsApi.create(body) as unknown as Record<string, unknown>);
      setProducts(prev => [created, ...prev]);
      setDialogOpen(false); setCreateForm({ ...EMPTY_CREATE }); setCreateErrors({});
      setSnack({ msg: `${created.name} created successfully`, severity: 'success' });
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes('duplicate key')) setSnack({ msg: `Uniqueness violation: record already exists`, severity: 'error' });
      else setSnack({ msg: `Create failed: ${msg}`, severity: 'error' });
    } finally { setSaving(false); }
  };

  const columns: GridColDef<Product>[] = [
    { field: 'name', headerName: 'Product Name', flex: 1.5, minWidth: 300, renderCell: (p) => (<Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>{p.row.primary_image ? <Box component="img" src={p.row.primary_image} alt={p.row.name} sx={{ width: 40, height: 40, borderRadius: 1, objectFit: 'cover', flexShrink: 0 }} /> : <Box sx={{ width: 40, height: 40, borderRadius: 1, bgcolor: alpha(fgMuted, 0.1), display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}><InventoryIcon sx={{ fontSize: 20, color: fgMuted }} /></Box>}<Box><Typography variant="body2" sx={{ fontWeight: 500, color: fg, fontSize: '0.85rem' }}>{p.row.name}</Typography><Typography variant="caption" sx={{ color: fgMuted }}>{p.row.sku ?? 'No SKU'}</Typography></Box></Box>) },
    { field: 'brand', headerName: 'Brand', width: 120 },
    { field: 'lifecycle_stage', headerName: 'Stage', width: 130, renderCell: (p) => <StageChip stage={p.value} /> },
    { field: 'category_name', headerName: 'Category', width: 160, renderCell: (p) => { const cat = p.row.category_name; const parent = p.row.parent_category_name; return cat ? (<Tooltip title={parent ? `${parent} > ${cat}` : cat}><Typography variant="body2" sx={{ fontSize: '0.8rem', color: fg }}>{cat}</Typography></Tooltip>) : <Typography variant="body2" sx={{ fontSize: '0.8rem', color: fgMuted }}>—</Typography>; } },
    { field: 'esg_rating', headerName: 'ESG', width: 70, align: 'center', renderCell: (p) => p.value ? <Chip label={p.value} size="small" sx={{ fontSize: '0.7rem', bgcolor: String(p.value).startsWith('A') ? alpha('#66BB6A', 0.15) : alpha('#FFA726', 0.15), color: String(p.value).startsWith('A') ? '#66BB6A' : '#FFA726' }} /> : '-' },
    { field: 'translations', headerName: 'Lang', width: 80, align: 'center', renderCell: (p) => { const count = Object.keys(p.value || {}).length; return count > 0 ? <Chip icon={<TranslateIcon sx={{ fontSize: 14 }} />} label={count} size="small" variant="outlined" sx={{ fontSize: '0.7rem' }} /> : '-'; }},
    { field: 'dq_score', headerName: 'DQ Score', width: 160, renderCell: (p) => <DqScoreBar value={p.value} /> },
    { field: 'completeness', headerName: 'Completeness', width: 160, renderCell: (p) => <DqScoreBar value={p.value} /> },
    { field: 'actions', headerName: '', width: 100, sortable: false, renderCell: (p) => (<Box><Tooltip title="View"><IconButton size="small" sx={{ color: fgMuted }} onClick={(e) => { e.stopPropagation(); openView(p.row.id); }}><VisibilityIcon fontSize="small" /></IconButton></Tooltip>{canEdit && <Tooltip title="Edit"><IconButton size="small" sx={{ color: fgMuted }} onClick={(e) => { e.stopPropagation(); openEdit(p.row.id); }}><EditIcon fontSize="small" /></IconButton></Tooltip>}</Box>) },
  ];

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <PageHeader eyebrow="Master data" title="Product Master" icon={<PageIcon />} subtitle="The Axway and SBS software portfolio, with its taxonomy and lifecycle" actions={pageTab === 0 && <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant="outlined" startIcon={<FileDownloadIcon />} size="small" onClick={() => { exportCsv(filtered); setSnack({ msg: `Exported ${filtered.length} products`, severity: 'info' }); }}>Export</Button>
          {canEdit && <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setDialogOpen(true); setCreateForm({ ...EMPTY_CREATE }); setCreateErrors({}); }}>New Product</Button>}
        </Box>} />
      <Tabs value={pageTab} onChange={(_, v) => setPageTab(v)} sx={{ mb: 2 }}>
        <Tab label="Records" icon={<InventoryIcon />} iconPosition="start" sx={{ minHeight: 48, textTransform: 'none' }} />
        <Tab label="Taxonomy" icon={<AccountTreeIcon />} iconPosition="start" sx={{ minHeight: 48, textTransform: 'none' }} />
      </Tabs>

      {pageTab === 1 && <ProductHierarchy />}

      {pageTab === 0 && <><Typography variant="subtitle1" sx={{ mb: 2 }}>{products.length} products — {products.filter(p => p.lifecycle_stage === 'PUBLISHED').length} published {loading && <CircularProgress size={14} sx={{ ml: 1 }} />}</Typography>
      <Card sx={{ mb: 2 }}><CardContent sx={{ py: 1.5, display: 'flex', gap: 2, alignItems: 'center' }}>
        <TextField placeholder="Search by name, SKU, EAN..." size="small" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 300 }} InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon sx={{ color: fgMuted }} /></InputAdornment> }} />
        <FormControl size="small" sx={{ minWidth: 150 }}><InputLabel>Stage</InputLabel><Select value={stageFilter} label="Stage" onChange={(e) => setStageFilter(e.target.value)}><MenuItem value="ALL">All Stages</MenuItem><MenuItem value="DRAFT">Draft</MenuItem><MenuItem value="ENRICHMENT">Enrichment</MenuItem><MenuItem value="REVIEW">Review</MenuItem><MenuItem value="APPROVED">Approved</MenuItem><MenuItem value="PUBLISHED">Published</MenuItem><MenuItem value="DISCONTINUED">Discontinued</MenuItem></Select></FormControl>
        <Button startIcon={<FilterListIcon />} size="small" sx={{ color: fgMuted }} onClick={(e) => setFilterAnchor(e.currentTarget)}>More Filters {activeFilters > 0 && <Chip label={activeFilters} size="small" sx={{ ml: 0.5, height: 18, fontSize: '0.65rem', bgcolor: '#9AC31C', color: '#fff' }} />}</Button>
        <Typography variant="caption" sx={{ ml: 'auto', color: fgMuted }}>{filtered.length} results</Typography>
      </CardContent></Card>
      <Popover open={!!filterAnchor} anchorEl={filterAnchor} onClose={() => setFilterAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
        <Box sx={{ p: 2.5, width: 300, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle2">Advanced Filters</Typography>
          <FormControl size="small" fullWidth><InputLabel>Brand</InputLabel><Select value={brandFilter} label="Brand" onChange={(e) => setBrandFilter(e.target.value)}><MenuItem value="ALL">All</MenuItem>{brands.map(b => <MenuItem key={b} value={b!}>{b}</MenuItem>)}</Select></FormControl>
          <FormControl size="small" fullWidth><InputLabel>ESG</InputLabel><Select value={esgFilter} label="ESG" onChange={(e) => setEsgFilter(e.target.value)}><MenuItem value="ALL">All</MenuItem>{['A+','A','B','C'].map(r => <MenuItem key={r} value={r}>{r}</MenuItem>)}</Select></FormControl>
          <Box><Typography variant="caption" sx={{ color: fgMuted }}>Price: €{priceRange[0]} — €{priceRange[1]}</Typography><Slider value={priceRange} onChange={(_, v) => setPriceRange(v as number[])} min={0} max={1000} valueLabelDisplay="auto" sx={{ mt: 1 }} /></Box>
          <Button size="small" onClick={() => { setBrandFilter('ALL'); setEsgFilter('ALL'); setPriceRange([0, 1000]); }}>Reset</Button>
        </Box>
      </Popover>
      {/* Bulk action bar */}
      {selectedIds.length > 0 && canEdit && (
        <Card sx={{ mb: 1, p: 1.5, display: 'flex', alignItems: 'center', gap: 2, bgcolor: alpha(theme.palette.primary.main, 0.06) }}>
          <Typography variant="body2" fontWeight={600}>{selectedIds.length} selected</Typography>
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Change stage to</InputLabel>
            <Select value={bulkStage} onChange={(e) => setBulkStage(e.target.value)} label="Change stage to">
              {['DRAFT','ENRICHMENT','REVIEW','APPROVED','PUBLISHED','DISCONTINUED'].map(s => <MenuItem key={s} value={s}>{s}</MenuItem>)}
            </Select>
          </FormControl>
          <Button variant="contained" size="small" disabled={!bulkStage || bulkSaving}
            startIcon={bulkSaving ? <CircularProgress size={14} /> : <SaveIcon />}
            onClick={async () => {
              setBulkSaving(true);
              try {
                const result = await goldenApi.bulkStage('PRODUCT', selectedIds as string[], bulkStage);
                setSnack({ msg: `Updated ${result.updated} product${result.updated !== 1 ? 's' : ''} to ${bulkStage}`, severity: 'success' });
                setSelectedIds([]); setBulkStage('');
                await fetchProducts();
              } catch (e) { setSnack({ msg: `Bulk update failed: ${(e as Error).message}`, severity: 'error' }); }
              finally { setBulkSaving(false); }
            }}>Apply</Button>
          <Button size="small" onClick={() => setSelectedIds([])}>Clear</Button>
        </Card>
      )}

      <Card sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 400 }}><DataGrid rows={filtered} columns={columns} loading={loading} pageSizeOptions={[10, 25, 50]} initialState={{ pagination: { paginationModel: { pageSize: 10 } } }} disableRowSelectionOnClick checkboxSelection rowSelectionModel={selectedIds} onRowSelectionModelChange={setSelectedIds} getRowHeight={() => 'auto'} getRowClassName={(params) => ['DISCONTINUED', 'ARCHIVED'].includes(params.row.lifecycle_stage) ? 'row-deactivated' : ''} sx={{ flex: 1, border: 'none', '& .MuiDataGrid-row': { cursor: 'pointer', minHeight: '60px !important' }, '& .MuiDataGrid-cell': { py: 1.5, display: 'flex', alignItems: 'center' }, '& .row-deactivated': { opacity: 0.5, bgcolor: alpha('#9E9E9E', 0.06) } }} onRowClick={(params) => openView(params.row.id)} /></Card>

      {/* Detail Drawer */}
      <Drawer anchor="right" open={!!selectedProduct} onClose={() => { setSelectedProduct(null); setEditing(false); setEditFields(null); setAiChangedFields(new Set()); }} PaperProps={{ sx: { width: { xs: '100%', md: 520 }, bgcolor: theme.palette.background.paper, p: 0 } }}>
        {selectedProduct && (<Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
          <Box sx={{ p: 2.5, borderBottom: t => `1px solid ${alpha(t.palette.common.white, 0.06)}` }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
              <StageChip stage={selectedProduct.lifecycle_stage} />
              {editing && <Chip label="Editing" size="small" color="warning" />}
              <Typography variant="caption" sx={{ ml: 'auto', color: fgMuted }}>MDM ID: {selectedProduct.golden_id || 'Pending'}</Typography>
            </Box>
            {editing ? <TextField value={editFields?.name ?? ''} onChange={(e) => pf('name', e.target.value)} variant="standard" fullWidth sx={{ '& input': { fontWeight: 700, fontSize: '1.3rem' } }} /> : <Typography variant="h5" sx={{ fontWeight: 700 }}>{selectedProduct.name}</Typography>}
            {!editing && selectedProduct.short_desc && <Typography variant="body2" sx={{ color: fgMuted, mt: 0.5 }}>{selectedProduct.short_desc}</Typography>}
          </Box>

          <Box sx={{ flex: 1, overflow: 'auto', p: 2.5 }}>
            {/* DQ Gauges */}
            <Box sx={{ display: 'flex', gap: 3, mb: 3, justifyContent: 'center' }}>
              {[{ label: 'DQ Score', value: selectedProduct.dq_score }, { label: 'Completeness', value: selectedProduct.completeness }].map(({ label, value }) => (
                <Box key={label} sx={{ textAlign: 'center' }}>
                  <Box sx={{ position: 'relative', display: 'inline-flex' }}>
                    <CircularProgress variant="determinate" value={value ?? 0} size={64} thickness={5} sx={{ color: (value ?? 0) >= 80 ? '#66BB6A' : (value ?? 0) >= 50 ? '#FFA726' : '#EF5350' }} />
                    <Box sx={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <Typography variant="body2" sx={{ fontWeight: 700, fontSize: '0.85rem' }}>{value != null ? `${Math.round(value)}%` : '—'}</Typography>
                    </Box>
                  </Box>
                  <Typography variant="caption" sx={{ display: 'block', color: fgMuted, mt: 0.5 }}>{label}</Typography>
                </Box>
              ))}
            </Box>

            {/* Product Details */}
            <Typography variant="overline" sx={{ color: fgMuted }}>Product Details</Typography>
            <Box sx={{ mt: 1, mb: 2 }}>
              {editing ? (<Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
                  {editFields?.primary_image && <Box component="img" src={editFields.primary_image} alt="Preview" sx={{ width: 64, height: 64, borderRadius: 1.5, objectFit: 'cover', flexShrink: 0, border: `1px solid ${dividerColor}` }} onError={(e: any) => { e.target.style.display = 'none'; }} />}
                  <TextField size="small" label="Image URL" value={editFields?.primary_image ?? ''} onChange={(e) => pf('primary_image', e.target.value)} fullWidth placeholder="https://cdn.example.com/..." />
                </Box>
                <TextField size="small" label="SKU" value={editFields?.sku ?? ''} onChange={(e) => pf('sku', e.target.value)} fullWidth sx={aiSx('sku')} />
                <TextField size="small" label="EAN" value={editFields?.ean ?? ''} onChange={(e) => pf('ean', e.target.value)} fullWidth sx={aiSx('ean')} />
                <TextField size="small" label="Brand" value={editFields?.brand ?? ''} onChange={(e) => pf('brand', e.target.value)} fullWidth sx={aiSx('brand')} />
                <TextField size="small" label="Manufacturer" value={editFields?.manufacturer ?? ''} onChange={(e) => pf('manufacturer', e.target.value)} fullWidth sx={aiSx('manufacturer')} />
                <FormControl size="small" fullWidth><InputLabel>Category</InputLabel><Select value={editFields?.category_id ?? ''} label="Category" onChange={(e) => pf('category_id', e.target.value)}>{categories.filter(c => !c.parentName).flatMap(root => [<ListSubheader key={`h-${root.id}`}>{root.name}</ListSubheader>, ...categories.filter(c => c.parentName === root.name).map(c => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)])}</Select></FormControl>
                <TextField size="small" label="Price (EUR)" value={editFields?.list_price ?? ''} onChange={(e) => pf('list_price', e.target.value)} type="number" fullWidth />
                <TextField size="small" label="Weight (kg)" value={editFields?.weight_kg ?? ''} onChange={(e) => pf('weight_kg', e.target.value)} type="number" fullWidth />
                <FormControl size="small" fullWidth><InputLabel>ESG</InputLabel><Select value={editFields?.esg_rating ?? ''} label="ESG" onChange={(e) => pf('esg_rating', e.target.value)}>{['A+','A','B','C'].map(r => <MenuItem key={r} value={r}>{r}</MenuItem>)}</Select></FormControl>
              </Box>) : (
                <>{selectedProduct.primary_image && <Box sx={{ display: 'flex', justifyContent: 'center', mb: 2 }}><Box component="img" src={selectedProduct.primary_image} alt={selectedProduct.name} sx={{ maxWidth: 160, maxHeight: 160, borderRadius: 2, objectFit: 'contain' }} /></Box>}
                {[['SKU', selectedProduct.sku], ['EAN', selectedProduct.ean], ['Brand', selectedProduct.brand], ['Manufacturer', selectedProduct.manufacturer], ['Category', selectedProduct.parent_category_name && selectedProduct.category_name ? `${selectedProduct.parent_category_name} > ${selectedProduct.category_name}` : selectedProduct.category_name], ['Type', selectedProduct.product_type], ['Price', selectedProduct.list_price ? `€${selectedProduct.list_price.toFixed(2)}` : null], ['Weight', selectedProduct.weight_kg ? `${selectedProduct.weight_kg} kg` : null], ['UoM', selectedProduct.unit_of_measure], ['ESG', selectedProduct.esg_rating], ['Hazardous', selectedProduct.hazardous ? 'Yes' : 'No']].map(([l, v]) => v && (<Box key={l as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="body2" sx={{ color: fgMuted }}>{l}</Typography><Typography variant="body2" sx={{ fontWeight: 500 }}>{v}</Typography></Box>))
              }</>)}
            </Box>

            {/* Description */}
            {editing && (<Box sx={{ mb: 2 }}><Typography variant="overline" sx={{ color: fgMuted }}>Description</Typography><Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, mt: 1 }}><TextField size="small" label="Short" value={editFields?.short_desc ?? ''} onChange={(e) => pf('short_desc', e.target.value)} fullWidth /><TextField size="small" label="Long" value={editFields?.long_desc ?? ''} onChange={(e) => pf('long_desc', e.target.value)} fullWidth multiline rows={3} /></Box></Box>)}
            {!editing && selectedProduct.long_desc && (<Box sx={{ mb: 2 }}><Typography variant="overline" sx={{ color: fgMuted }}>Full Description</Typography><Typography variant="body2" sx={{ mt: 0.5, color: fgMuted }}>{selectedProduct.long_desc}</Typography></Box>)}

            {/* Translations */}
            {!editing && Object.keys(selectedProduct.translations).length > 0 && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="overline" sx={{ color: fgMuted }}>Translations</Typography>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mt: 1 }}>
                  {Object.entries(selectedProduct.translations).map(([lang, fields]) => {
                    const flag = ({ fr: '\uD83C\uDDEB\uD83C\uDDF7', de: '\uD83C\uDDE9\uD83C\uDDEA', pl: '\uD83C\uDDF5\uD83C\uDDF1', es: '\uD83C\uDDEA\uD83C\uDDF8', it: '\uD83C\uDDEE\uD83C\uDDF9', nl: '\uD83C\uDDF3\uD83C\uDDF1', en: '\uD83C\uDDEC\uD83C\uDDE7' } as Record<string, string>)[lang] || lang.toUpperCase();
                    const f = fields as Record<string, string>;
                    return (
                      <Box key={lang} sx={{ p: 1.5, bgcolor: alpha(fg, 0.03), borderRadius: 1.5, border: `1px solid ${dividerColor}` }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                          <Typography sx={{ fontSize: '1.1rem' }}>{flag}</Typography>
                          <Chip label={lang.toUpperCase()} size="small" sx={{ fontSize: '0.6rem', fontWeight: 700, height: 20 }} />
                        </Box>
                        {Object.entries(f).map(([k, v]) => (
                          <Box key={k} sx={{ display: 'flex', gap: 1, py: 0.25 }}>
                            <Typography variant="caption" sx={{ color: fgMuted, minWidth: 60 }}>{k}</Typography>
                            <Typography variant="caption" sx={{ color: fg }}>{v}</Typography>
                          </Box>
                        ))}
                      </Box>
                    );
                  })}
                </Box>
              </Box>
            )}

            {/* Source */}
            <Typography variant="overline" sx={{ color: fgMuted }}>Source</Typography>
            <Box sx={{ mt: 0.5 }}>
              {[['System', selectedProduct.source_system], ['Source ID', selectedProduct.source_id], ['Created', new Date(selectedProduct.created_at).toLocaleString()], ['Updated', new Date(selectedProduct.updated_at).toLocaleString()]].map(([l, v]) => v && (<Box key={l as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="caption" sx={{ color: fgMuted }}>{l}</Typography><Typography variant="caption">{v}</Typography></Box>))}
            </Box>
          </Box>

          <Box sx={{ p: 2, borderTop: t => `1px solid ${alpha(t.palette.common.white, 0.06)}`, display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            {editing ? (<>
              <Button onClick={() => { setEditing(false); setEditFields(null); setAiChangedFields(new Set()); }} disabled={saving}>Cancel</Button>
              <Button variant="contained" startIcon={saving ? <CircularProgress size={16} /> : <SaveIcon />} onClick={handleSave} color="success" disabled={saving} sx={{ ml: 'auto' }}>Save</Button>
            </>) : (<>
              {canEdit && <Button color="warning" size="small" startIcon={<ArchiveIcon />} onClick={handleDeactivate} disabled={saving}>Deactivate</Button>}
              {currentUser?.role === 'ADMIN' && <Button color="error" size="small" startIcon={<DeleteIcon />} onClick={handleDelete} disabled={saving}>Delete</Button>}
              {canEdit && <Button size="small" startIcon={<ContentCopyIcon />} onClick={() => { setCreateForm({ ...productToEditable(selectedProduct), source_system: selectedProduct.source_system || '', source_id: `${selectedProduct.source_id || ''}-COPY` }); setCreateErrors({}); setDialogOpen(true); setSelectedProduct(null); }} sx={{ color: '#FFA726' }}>Duplicate</Button>}
              {canEdit && <Button size="small" startIcon={aiLoading ? <CircularProgress size={14} /> : <AutoFixHighIcon />} onClick={handleRemediate} disabled={aiLoading} sx={{ color: '#AB47BC' }}>AI Fix</Button>}
              <Tooltip title="Translate to French"><Button size="small" startIcon={<TranslateIcon2 />} disabled={aiLoading} sx={{ color: '#9AC31C', minWidth: 0 }} onClick={() => handleTranslate('fr')}>FR</Button></Tooltip>
              <Tooltip title="Translate to German"><Button size="small" startIcon={<TranslateIcon2 />} disabled={aiLoading} sx={{ color: '#9AC31C', minWidth: 0 }} onClick={() => handleTranslate('de')}>DE</Button></Tooltip>
              <Tooltip title="Translate to Polish"><Button size="small" startIcon={<TranslateIcon2 />} disabled={aiLoading} sx={{ color: '#9AC31C', minWidth: 0 }} onClick={() => handleTranslate('pl')}>PL</Button></Tooltip>
              {canEdit && <Button variant="contained" size="small" startIcon={<EditIcon />} onClick={() => { setEditFields(productToEditable(selectedProduct)); setEditing(true); }} sx={{ ml: 'auto' }}>Edit</Button>}
            </>)}
          </Box>
        </Box>)}
      </Drawer>

      {/* Create */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>Create New Product</DialogTitle>
        <DialogContent dividers>
          {duplicates.length > 0 && (<Alert severity="warning" icon={<WarningAmberIcon />} sx={{ mb: 2, bgcolor: alpha('#FFA726', 0.08) }}><Typography variant="subtitle2" sx={{ mb: 0.5 }}>Potential duplicates</Typography>{duplicates.map(d => <Typography key={d.id} variant="caption" display="block">{d.name} ({d.sku ?? 'no SKU'}) — {d.score}%</Typography>)}</Alert>)}
          <Grid container spacing={2} sx={{ mt: 0.5 }}>
            <Grid size={{ xs: 12 }}><Typography variant="overline" sx={{ color: fgMuted }}>Source (required)</Typography></Grid>
            <Grid size={{ xs: 12, md: 6 }}><FormControl fullWidth error={!!createErrors.source_system} required><InputLabel>Source</InputLabel><Select value={createForm.source_system} label="Source" onChange={(e) => pcf('source_system', e.target.value)}><MenuItem value="PIM_FR">PIM FR</MenuItem><MenuItem value="PIM_UK">PIM UK</MenuItem><MenuItem value="LEGACY_DE">Legacy DE</MenuItem><MenuItem value="MANUAL">Manual</MenuItem></Select>{createErrors.source_system && <Typography variant="caption" color="error">{createErrors.source_system}</Typography>}</FormControl></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth label="Source ID" required value={createForm.source_id} onChange={(e) => pcf('source_id', e.target.value)} error={!!createErrors.source_id} helperText={createErrors.source_id} /></Grid>
            <Grid size={{ xs: 12 }}><Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><Typography variant="overline" sx={{ color: fgMuted, mt: 1 }}>Identity</Typography><Button size="small" startIcon={suggesting ? <CircularProgress size={14} /> : <AutoFixHighIcon />} onClick={aiSuggestProduct} disabled={suggesting || !createForm.name.trim()} sx={{ color: '#AB47BC', fontSize: '0.7rem' }}>AI Suggest</Button></Box></Grid>
            <Grid size={{ xs: 12 }}><TextField fullWidth label="Product Name" required value={createForm.name} onChange={(e) => pcf('name', e.target.value)} error={!!createErrors.name} helperText={createErrors.name} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="SKU" value={createForm.sku} onChange={(e) => pcf('sku', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="EAN" value={createForm.ean} onChange={(e) => pcf('ean', e.target.value)} error={!!createErrors.ean} helperText={createErrors.ean} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="Brand" value={createForm.brand} onChange={(e) => pcf('brand', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth label="Manufacturer" value={createForm.manufacturer} onChange={(e) => pcf('manufacturer', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 6 }}><FormControl fullWidth><InputLabel>Type</InputLabel><Select value={createForm.product_type} label="Type" onChange={(e) => pcf('product_type', e.target.value)}><MenuItem value="STANDARD">Standard</MenuItem><MenuItem value="SERVICE">Service</MenuItem><MenuItem value="BUNDLE">Bundle</MenuItem><MenuItem value="CUSTOM">Custom</MenuItem></Select></FormControl></Grid>
            <Grid size={{ xs: 12, md: 6 }}><FormControl fullWidth><InputLabel>Category</InputLabel><Select value={createForm.category_id} label="Category" onChange={(e) => pcf('category_id', e.target.value)}>{categories.filter(c => !c.parentName).flatMap(root => [<ListSubheader key={`h-${root.id}`}>{root.name}</ListSubheader>, ...categories.filter(c => c.parentName === root.name).map(c => <MenuItem key={c.id} value={String(c.id)}>{c.name}</MenuItem>)])}</Select></FormControl></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth label="Short Desc" value={createForm.short_desc} onChange={(e) => pcf('short_desc', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth label="Long Desc" value={createForm.long_desc} onChange={(e) => pcf('long_desc', e.target.value)} /></Grid>
            <Grid size={{ xs: 12 }}><TextField fullWidth label="Image URL" value={createForm.primary_image} onChange={(e) => pcf('primary_image', e.target.value)} placeholder="https://cdn.example.com/..." /></Grid>
            <Grid size={{ xs: 12 }}><Typography variant="overline" sx={{ color: fgMuted, mt: 1 }}>Pricing</Typography></Grid>
            <Grid size={{ xs: 12, md: 3 }}><TextField fullWidth label="Price" value={createForm.list_price} onChange={(e) => pcf('list_price', e.target.value)} type="number" /></Grid>
            <Grid size={{ xs: 12, md: 3 }}><FormControl fullWidth><InputLabel>Currency</InputLabel><Select value={createForm.currency_code} label="Currency" onChange={(e) => pcf('currency_code', e.target.value)}>{['EUR','GBP','USD','PLN'].map(c => <MenuItem key={c} value={c}>{c}</MenuItem>)}</Select></FormControl></Grid>
            <Grid size={{ xs: 12, md: 3 }}><TextField fullWidth label="Weight (kg)" value={createForm.weight_kg} onChange={(e) => pcf('weight_kg', e.target.value)} type="number" /></Grid>
            <Grid size={{ xs: 12, md: 3 }}><FormControl fullWidth><InputLabel>UoM</InputLabel><Select value={createForm.unit_of_measure} label="UoM" onChange={(e) => pcf('unit_of_measure', e.target.value)}>{['EACH','REAM','BOX','SET','ROLL','BOTTLE'].map(u => <MenuItem key={u} value={u}>{u}</MenuItem>)}</Select></FormControl></Grid>
          </Grid>
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'space-between', px: 3 }}>
          
          <Box><Button onClick={() => setDialogOpen(false)} disabled={saving}>Cancel</Button><Button variant="contained" onClick={handleCreate} startIcon={saving ? <CircularProgress size={16} /> : <AddIcon />} disabled={saving}>Create Product</Button></Box>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}><Alert severity={snack?.severity ?? 'success'} onClose={() => setSnack(null)} variant="filled">{snack?.msg}</Alert></Snackbar>
      </>}
    </Box>
  );
}
