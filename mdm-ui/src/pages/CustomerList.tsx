import { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Box, Typography, Card, CardContent, TextField, InputAdornment, Button,
  IconButton, Chip, Dialog, DialogTitle, DialogContent, DialogActions,
  Drawer,
  alpha, Tooltip, MenuItem, Select, FormControl, InputLabel, Grid2 as Grid, useTheme,
  Snackbar, Alert, Popover, Slider, CircularProgress, Tabs, Tab,
} from '@mui/material';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import SearchIcon from '@mui/icons-material/Search';
import AddIcon from '@mui/icons-material/Add';
import EditIcon from '@mui/icons-material/Edit';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import FilterListIcon from '@mui/icons-material/FilterList';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import SaveIcon from '@mui/icons-material/Save';
import DeleteIcon from '@mui/icons-material/Delete';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import ArchiveIcon from '@mui/icons-material/Archive';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import PeopleIcon from '@mui/icons-material/People';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import StageChip from '../components/StageChip';
import CustomerHierarchy from '../components/CustomerHierarchy';
import DqScoreBar from '../components/DqScoreBar';
import { customersApi, goldenApi, workflowApi, dqApi } from '../api/client';
import type { GridRowSelectionModel } from '@mui/x-data-grid';
import type { Customer } from '../types/models';
import { useUser } from '../context/UserContext';
import { useBrand } from '../config/BrandContext';
import PageHeader from '../components/common/PageHeader';
import PageIcon from '@mui/icons-material/People';

function parseCustomer(c: Customer | Record<string, unknown>): Customer {
  return { ...c, dq_score: c.dq_score != null ? parseFloat(String(c.dq_score)) : null, completeness: c.completeness != null ? parseFloat(String(c.completeness)) : null, extended_attrs: (c.extended_attrs as Record<string, unknown>) || {} } as Customer;
}

type EditableFields = {
  legal_name: string; trade_name: string; tax_id: string; duns_number: string;
  siren: string; siret: string; address_line1: string; city: string;
  postal_code: string; country_code: string; phone: string; email: string;
  website: string; customer_type: string; segment: string; industry_code: string;
};
type CreateForm = EditableFields & { source_system: string; source_id: string };
type Errors = Partial<Record<keyof CreateForm, string>>;

const COUNTRY_CODES = [
  { code: 'AUS', name: 'Australia' }, { code: 'BEL', name: 'Belgium' }, { code: 'BRA', name: 'Brazil' },
  { code: 'CAN', name: 'Canada' }, { code: 'CZE', name: 'Czech Republic' }, { code: 'DNK', name: 'Denmark' },
  { code: 'FRA', name: 'France' }, { code: 'DEU', name: 'Germany' }, { code: 'IRL', name: 'Ireland' },
  { code: 'ITA', name: 'Italy' }, { code: 'NLD', name: 'Netherlands' }, { code: 'NOR', name: 'Norway' },
  { code: 'POL', name: 'Poland' }, { code: 'SVK', name: 'Slovakia' }, { code: 'KOR', name: 'South Korea' },
  { code: 'ESP', name: 'Spain' }, { code: 'SWE', name: 'Sweden' }, { code: 'CHE', name: 'Switzerland' },
  { code: 'GBR', name: 'United Kingdom' }, { code: 'USA', name: 'United States' },
];

const EMPTY_CREATE: CreateForm = {
  legal_name: '', trade_name: '', tax_id: '', duns_number: '', siren: '', siret: '',
  address_line1: '', city: '', postal_code: '', country_code: '', phone: '', email: '',
  website: '', customer_type: '', segment: '', industry_code: '', source_system: '', source_id: '',
};

function customerToEditable(c: Customer): EditableFields {
  return {
    legal_name: c.legal_name || '', trade_name: c.trade_name || '', tax_id: c.tax_id || '',
    duns_number: c.duns_number || '', siren: c.siren || '', siret: c.siret || '',
    address_line1: c.address_line1 || '', city: c.city || '', postal_code: c.postal_code || '',
    country_code: c.country_code || '', phone: c.phone || '', email: c.email || '',
    website: c.website || '', customer_type: c.customer_type || '', segment: c.segment || '',
    industry_code: c.industry_code || '',
  };
}

function similarity(a: string, b: string): number {
  const al = a.toLowerCase(), bl = b.toLowerCase();
  if (al === bl) return 1;
  if (al.includes(bl) || bl.includes(al)) return 0.8;
  const wa = al.split(/\s+/), wb = bl.split(/\s+/);
  const common = wa.filter(w => wb.some(x => x.includes(w) || w.includes(x)));
  return common.length / Math.max(wa.length, wb.length);
}

function exportCsv(customers: Customer[]) {
  const headers = ['legal_name','trade_name','source_system','source_id','lifecycle_stage','customer_type','segment','country_code','city','tax_id','dq_score','completeness','email','phone'];
  const rows = customers.map(c => headers.map(h => { const v = c[h as keyof Customer]; const s = v == null ? '' : String(v); return s.includes(',') ? `"${s}"` : s; }).join(','));
  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `customers_export_${new Date().toISOString().slice(0,10)}.csv`; a.click(); URL.revokeObjectURL(url);
}

export default function CustomerList() {
  const { canEdit, currentUser } = useUser();
  const brand = useBrand();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [editing, setEditing] = useState(false);
  const [editFields, setEditFields] = useState<EditableFields | null>(null);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'error' | 'warning' | 'info' } | null>(null);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateForm>({ ...EMPTY_CREATE });
  const [createErrors, setCreateErrors] = useState<Errors>({});
  const [filterAnchor, setFilterAnchor] = useState<HTMLElement | null>(null);
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [dqRange, setDqRange] = useState<number[]>([0, 100]);
  const [pageTab, setPageTab] = useState(0);
  const [selectedIds, setSelectedIds] = useState<GridRowSelectionModel>([]);
  const [bulkStage, setBulkStage] = useState('');
  const [bulkSaving, setBulkSaving] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [aiChangedFields, setAiChangedFields] = useState<Set<string>>(new Set());
  const theme = useTheme();
  const fg = theme.palette.text.primary;
  const fgMuted = theme.palette.text.secondary;
  const dividerColor = theme.palette.divider;

  const aiSuggestCustomer = async () => {
    if (!createForm.legal_name.trim()) { setSnack({ msg: 'Enter a legal name first', severity: 'warning' }); return; }
    setSuggesting(true);
    try {
      const prompt = `You are an MDM data steward for ${brand.llmContext}.
Given this customer name: "${createForm.legal_name}"
${createForm.country_code ? `Country: ${createForm.country_code}` : ''}
${createForm.customer_type ? `Type: ${createForm.customer_type}` : ''}

Suggest realistic values for the EMPTY fields below. Return ONLY a JSON object with the field names as keys.
Only include fields you can reasonably infer. Do NOT invent tax/DUNS/SIREN numbers — leave them out if unknown.
Fields: trade_name, address_line1, city, postal_code, country_code (ISO 3166 alpha-3), phone (international format), email, website, customer_type (ENTERPRISE|SMB|PROSPECT|PUBLIC_SECTOR), segment (OFFICE|INDUSTRIAL|HOSPITALITY|HEALTHCARE).
Return ONLY the JSON, no markdown.`;
      const res = await fetch('/api/ai/complete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt }) });
      const data = await res.json();
      const raw = String(data.completion || '{}');
      const jsonMatch = raw.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const suggestions = JSON.parse(jsonMatch[0]) as Record<string, string>;
        setCreateForm(prev => {
          const next = { ...prev };
          for (const [k, v] of Object.entries(suggestions)) {
            if (k in next && !next[k as keyof CreateForm]?.trim() && v) {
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

  const fetchCustomers = useCallback(async () => {
    try {
      setLoading(true);
      const data = await customersApi.list();
      setCustomers(data.map(c => parseCustomer(c as unknown as Record<string, unknown>)));
    } catch (e) { setSnack({ msg: `Failed to load customers: ${(e as Error).message}`, severity: 'error' }); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { fetchCustomers(); }, [fetchCustomers]);

  // Rule-by-rule DQ outcome for the open record, so the score is explainable
  const [dqRules, setDqRules] = useState<{ rule_code: string; rule_name: string; severity: string; passed: boolean }[]>([]);
  useEffect(() => {
    if (!selectedCustomer) { setDqRules([]); return; }
    dqApi.entity('CUSTOMER', selectedCustomer.id).then(setDqRules).catch(() => setDqRules([]));
  }, [selectedCustomer]);
  const failedRules = dqRules.filter(r => !r.passed);

  const countries = useMemo(() => [...new Set(customers.map(c => c.country_code).filter(Boolean))].sort(), [customers]);

  const duplicates = useMemo(() => {
    if (!createForm.legal_name || createForm.legal_name.length < 3) return [];
    return customers.filter(c => similarity(c.legal_name, createForm.legal_name) >= 0.6)
      .map(c => ({ id: c.id, name: c.legal_name, source: c.source_system, score: Math.round(similarity(c.legal_name, createForm.legal_name) * 100) }))
      .sort((a, b) => b.score - a.score).slice(0, 5);
  }, [createForm.legal_name, customers]);

  const filtered = customers.filter((c) => {
    const matchesSearch = !search || c.legal_name.toLowerCase().includes(search.toLowerCase()) || (c.trade_name?.toLowerCase().includes(search.toLowerCase()));
    const matchesStage = stageFilter === 'ALL' || c.lifecycle_stage === stageFilter;
    const matchesType = typeFilter === 'ALL' || c.customer_type === typeFilter;
    const matchesCountry = countryFilter === 'ALL' || c.country_code === countryFilter;
    const matchesDq = (c.dq_score ?? 0) >= dqRange[0] && (c.dq_score ?? 0) <= dqRange[1];
    return matchesSearch && matchesStage && matchesType && matchesCountry && matchesDq;
  });

  const activeFilters = [typeFilter !== 'ALL', countryFilter !== 'ALL', dqRange[0] > 0 || dqRange[1] < 100].filter(Boolean).length;

  const handleEdit = () => { if (!selectedCustomer) return; setEditFields(customerToEditable(selectedCustomer)); setEditing(true); };
  const handleSave = async () => {
    if (!selectedCustomer || !editFields) return;
    if (!editFields.legal_name.trim()) { setSnack({ msg: 'Legal name is required', severity: 'error' }); return; }
    try {
      setSaving(true);
      const raw = await customersApi.update(selectedCustomer.id, editFields) as unknown as Record<string, unknown>;
      const pendingChanges = (raw.pending_changes ?? []) as { label: string; approver: string; status: string }[];
      const updated = parseCustomer(raw);
      setCustomers(prev => prev.map(c => c.id === updated.id ? updated : c));
      setSelectedCustomer(updated); setEditing(false); setEditFields(null);
      if (pendingChanges.length) {
        const owner = (a: string) => a === 'FINANCE' ? 'Finance' : 'Sales';
        const created = pendingChanges.filter(p => p.status === 'CREATED').map(p => `${p.label} → ${owner(p.approver)}`);
        const blocked = pendingChanges.filter(p => p.status === 'ALREADY_PENDING').map(p => p.label);
        setSnack({ msg: [created.length ? `Sent for approval: ${created.join(', ')}` : '', blocked.length ? `Already pending: ${blocked.join(', ')}` : ''].filter(Boolean).join(' · ') + ' — see Change Approvals', severity: 'warning' });
      } else {
        setSnack({ msg: `${updated.legal_name} updated successfully`, severity: 'success' });
      }
    } catch (e) { setSnack({ msg: `Save failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };
  const handleCancelEdit = () => { setEditing(false); setEditFields(null); setAiChangedFields(new Set()); };
  const handleClose = () => { setSelectedCustomer(null); setEditing(false); setEditFields(null); setAiChangedFields(new Set()); };

  const aiHighlight = { '& .MuiOutlinedInput-root': { bgcolor: alpha('#AB47BC', 0.08), borderColor: '#AB47BC' }, '& .MuiInputLabel-root': { color: '#AB47BC' } };
  const aiSx = (field: string) => aiChangedFields.has(field) ? aiHighlight : undefined;
  const handleDelete = async () => {
    if (!selectedCustomer) return;
    if (!window.confirm(`Delete ${selectedCustomer.legal_name}?\n\nThis will soft-delete the record.`)) return;
    try {
      setSaving(true);
      await customersApi.delete(selectedCustomer.id);
      setCustomers(prev => prev.filter(c => c.id !== selectedCustomer.id));
      handleClose();
      setSnack({ msg: `${selectedCustomer.legal_name} deleted`, severity: 'warning' });
    } catch (e) { setSnack({ msg: `Delete failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };
  const handleDeactivate = async () => {
    if (!selectedCustomer) return;
    if (!window.confirm(`Request deactivation for ${selectedCustomer.legal_name}?\n\nThis will create a workflow for review and approval.`)) return;
    try {
      setSaving(true);
      await workflowApi.create({ entity_type: 'CUSTOMER', entity_id: selectedCustomer.id, workflow_type: 'DEACTIVATION', priority: 'MEDIUM' });
      handleClose();
      setSnack({ msg: `Deactivation workflow created for ${selectedCustomer.legal_name}`, severity: 'success' });
    } catch (e) { setSnack({ msg: `Deactivation failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };
  const [aiLoading, setAiLoading] = useState(false);

  const handleRemediate = async () => {
    if (!selectedCustomer) return;
    try {
      setAiLoading(true);
      const res = await fetch('/api/ai/remediate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entity_type: 'CUSTOMER', entity_data: editing ? editFields : selectedCustomer }) });
      const data = await res.json();
      if (data.suggestions && Object.keys(data.suggestions).length > 0) {
        const changedKeys = new Set<string>();
        if (editing && editFields) {
          const merged = { ...editFields };
          for (const [k, v] of Object.entries(data.suggestions)) {
            if (k in merged && String(v) !== (merged as Record<string, string>)[k]) {
              (merged as Record<string, string>)[k] = String(v);
              changedKeys.add(k);
            }
          }
          setEditFields(merged);
          setAiChangedFields(changedKeys);
          setSnack({ msg: `AI suggested ${changedKeys.size} correction${changedKeys.size !== 1 ? 's' : ''} — highlighted fields updated, review and save`, severity: 'info' });
        } else {
          const original = customerToEditable(selectedCustomer);
          const merged = { ...original };
          for (const [k, v] of Object.entries(data.suggestions)) {
            if (k in merged && String(v) !== (merged as Record<string, string>)[k]) {
              (merged as Record<string, string>)[k] = String(v);
              changedKeys.add(k);
            }
          }
          setEditFields(merged);
          setEditing(true);
          setAiChangedFields(changedKeys);
          setSnack({ msg: `AI suggested ${changedKeys.size} correction${changedKeys.size !== 1 ? 's' : ''} — highlighted fields updated, review and save`, severity: 'info' });
        }
      } else { setSnack({ msg: 'AI found no corrections needed', severity: 'success' }); }
    } catch (e) { setSnack({ msg: `AI error: ${(e as Error).message}`, severity: 'error' }); }
    finally { setAiLoading(false); }
  };

  const ef = (field: keyof EditableFields, value: string) => setEditFields(prev => prev ? { ...prev, [field]: value } : prev);
  const cf = (field: keyof CreateForm, value: string) => { setCreateForm(prev => ({ ...prev, [field]: value })); setCreateErrors(prev => { const n = { ...prev }; delete n[field]; return n; }); };

  const handleCreate = async () => {
    const errs: Errors = {};
    if (!createForm.legal_name.trim()) errs.legal_name = 'Legal name is required';
    if (!createForm.source_system) errs.source_system = 'Source system is required';
    if (!createForm.source_id.trim()) errs.source_id = 'Source ID is required';
    if (createForm.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(createForm.email)) errs.email = 'Invalid email format';
    if (createForm.phone && !/^\+?[\d\s\-().]{7,20}$/.test(createForm.phone)) errs.phone = 'Invalid phone (digits, spaces, +, -, () allowed)';
    if (createForm.duns_number && !/^\d{9}$/.test(createForm.duns_number)) errs.duns_number = 'DUNS must be 9 digits';
    if (createForm.siret && !/^\d{14}$/.test(createForm.siret)) errs.siret = 'SIRET must be 14 digits';
    setCreateErrors(errs);
    if (Object.keys(errs).length > 0) { setSnack({ msg: `${Object.keys(errs).length} validation error(s)`, severity: 'error' }); return; }
    if (duplicates.length > 0 && duplicates[0].score >= 80 && !window.confirm(`Potential duplicate:\n• ${duplicates[0].name} (${duplicates[0].score}% match)\n\nProceed anyway?`)) return;
    try {
      setSaving(true);
      const created = parseCustomer(await customersApi.create(createForm) as unknown as Record<string, unknown>);
      setCustomers(prev => [created, ...prev]);
      setDialogOpen(false); setCreateForm({ ...EMPTY_CREATE }); setCreateErrors({});
      setSnack({ msg: `${created.legal_name} created successfully`, severity: 'success' });
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes('duplicate key')) setSnack({ msg: `Uniqueness violation: ${createForm.source_system}/${createForm.source_id} already exists`, severity: 'error' });
      else setSnack({ msg: `Create failed: ${msg}`, severity: 'error' });
    } finally { setSaving(false); }
  };

  const openView = (id: string) => { const c = customers.find(x => x.id === id); if (c) { setSelectedCustomer(c); setEditing(false); setEditFields(null); } };
  const openEdit = (id: string) => { const c = customers.find(x => x.id === id); if (c) { setSelectedCustomer(c); setEditFields(customerToEditable(c)); setEditing(true); } };

  const columns: GridColDef<Customer>[] = [
    { field: 'legal_name', headerName: 'Legal Name', flex: 1.5, minWidth: 200, renderCell: (p) => (
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <Typography variant="body2" sx={{ fontWeight: 500, color: fg, fontSize: '0.85rem' }}>{p.row.legal_name}</Typography>
        {p.row.trade_name && <Typography variant="caption" sx={{ color: fgMuted }}>{p.row.trade_name}</Typography>}
      </Box>
    )},
    { field: 'source_system', headerName: 'Source', width: 100, renderCell: (p) => <Chip label={p.value} size="small" variant="outlined" sx={{ fontSize: '0.7rem' }} /> },
    { field: 'lifecycle_stage', headerName: 'Stage', width: 120, renderCell: (p) => <StageChip stage={p.value} /> },
    { field: 'customer_type', headerName: 'Type', width: 120, renderCell: (p) => <Typography variant="caption">{p.value ?? '-'}</Typography> },
    { field: 'country_code', headerName: 'Country', width: 80, align: 'center' },
    { field: 'segment', headerName: 'Segment', width: 110 },
    { field: 'dq_score', headerName: 'DQ Score', width: 160, renderCell: (p) => <DqScoreBar value={p.value} /> },
    { field: 'completeness', headerName: 'Completeness', width: 160, renderCell: (p) => <DqScoreBar value={p.value} /> },
    { field: 'actions', headerName: '', width: 100, sortable: false, renderCell: (p) => (
      <Box>
        <Tooltip title="View"><IconButton size="small" sx={{ color: fgMuted }} onClick={(e) => { e.stopPropagation(); openView(p.row.id); }}><VisibilityIcon fontSize="small" /></IconButton></Tooltip>
        {canEdit && <Tooltip title="Edit"><IconButton size="small" sx={{ color: fgMuted }} onClick={(e) => { e.stopPropagation(); openEdit(p.row.id); }}><EditIcon fontSize="small" /></IconButton></Tooltip>}
      </Box>
    )},
  ];

  return (
    <Box>
      <PageHeader eyebrow="Master data" title="Customer Master" icon={<PageIcon />} subtitle="Accounts from Salesforce Axway and Salesforce SBS, mastered into one Golden Record each" actions={pageTab === 0 && <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant="outlined" startIcon={<FileDownloadIcon />} size="small" onClick={() => { exportCsv(filtered); setSnack({ msg: `Exported ${filtered.length} customers`, severity: 'info' }); }}>Export</Button>
          {canEdit && <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setDialogOpen(true); setCreateForm({ ...EMPTY_CREATE }); setCreateErrors({}); }}>New Customer</Button>}
        </Box>} />
      <Tabs value={pageTab} onChange={(_, v) => setPageTab(v)} sx={{ mb: 2 }}>
        <Tab label="Records" icon={<PeopleIcon />} iconPosition="start" sx={{ minHeight: 48, textTransform: 'none' }} />
        <Tab label="Hierarchy" icon={<AccountTreeIcon />} iconPosition="start" sx={{ minHeight: 48, textTransform: 'none' }} />
      </Tabs>

      {pageTab === 1 && <CustomerHierarchy />}

      {pageTab === 0 && <><Typography variant="subtitle1" sx={{ mb: 2 }}>{customers.length} records across {new Set(customers.map(c => c.source_system)).size} source systems {loading && <CircularProgress size={14} sx={{ ml: 1 }} />}</Typography>

      <Card sx={{ mb: 2 }}>
        <CardContent sx={{ py: 1.5, display: 'flex', gap: 2, alignItems: 'center' }}>
          <TextField placeholder="Search customers..." size="small" value={search} onChange={(e) => setSearch(e.target.value)} sx={{ minWidth: 300 }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon sx={{ color: fgMuted }} /></InputAdornment> }} />
          <FormControl size="small" sx={{ minWidth: 150 }}><InputLabel>Stage</InputLabel>
            <Select value={stageFilter} label="Stage" onChange={(e) => setStageFilter(e.target.value)}>
              <MenuItem value="ALL">All Stages</MenuItem><MenuItem value="DRAFT">Draft</MenuItem><MenuItem value="REVIEW">Review</MenuItem>
              <MenuItem value="VALIDATED">Validated</MenuItem><MenuItem value="ACTIVE">Active</MenuItem><MenuItem value="SUSPENDED">Suspended</MenuItem><MenuItem value="ARCHIVED">Archived</MenuItem>
            </Select>
          </FormControl>
          <Button startIcon={<FilterListIcon />} size="small" sx={{ color: fgMuted }} onClick={(e) => setFilterAnchor(e.currentTarget)}>
            More Filters {activeFilters > 0 && <Chip label={activeFilters} size="small" sx={{ ml: 0.5, height: 18, fontSize: '0.65rem', bgcolor: '#9AC31C', color: fg }} />}
          </Button>
          <Typography variant="caption" sx={{ ml: 'auto', color: fgMuted }}>{filtered.length} results</Typography>
        </CardContent>
      </Card>

      <Popover open={!!filterAnchor} anchorEl={filterAnchor} onClose={() => setFilterAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
        <Box sx={{ p: 2.5, width: 300, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <Typography variant="subtitle2">Advanced Filters</Typography>
          <FormControl size="small" fullWidth><InputLabel>Customer Type</InputLabel>
            <Select value={typeFilter} label="Customer Type" onChange={(e) => setTypeFilter(e.target.value)}>
              <MenuItem value="ALL">All Types</MenuItem><MenuItem value="ENTERPRISE">Enterprise</MenuItem><MenuItem value="SMB">SMB</MenuItem>
              <MenuItem value="PROSPECT">Prospect</MenuItem><MenuItem value="PUBLIC_SECTOR">Public Sector</MenuItem>
            </Select>
          </FormControl>
          <FormControl size="small" fullWidth><InputLabel>Country</InputLabel>
            <Select value={countryFilter} label="Country" onChange={(e) => setCountryFilter(e.target.value)}>
              <MenuItem value="ALL">All Countries</MenuItem>{countries.map(c => <MenuItem key={c} value={c!}>{c}</MenuItem>)}
            </Select>
          </FormControl>
          <Box>
            <Typography variant="caption" sx={{ color: fgMuted }}>DQ Score: {dqRange[0]}% — {dqRange[1]}%</Typography>
            <Slider value={dqRange} onChange={(_, v) => setDqRange(v as number[])} valueLabelDisplay="auto" min={0} max={100} sx={{ mt: 1 }} />
          </Box>
          <Button size="small" onClick={() => { setTypeFilter('ALL'); setCountryFilter('ALL'); setDqRange([0, 100]); }}>Reset</Button>
        </Box>
      </Popover>

      {/* Bulk action bar */}
      {selectedIds.length > 0 && canEdit && (
        <Card sx={{ mb: 1, p: 1.5, display: 'flex', alignItems: 'center', gap: 2, bgcolor: alpha(theme.palette.primary.main, 0.06) }}>
          <Typography variant="body2" fontWeight={600}>{selectedIds.length} selected</Typography>
          <FormControl size="small" sx={{ minWidth: 160 }}>
            <InputLabel>Change stage to</InputLabel>
            <Select value={bulkStage} onChange={(e) => setBulkStage(e.target.value)} label="Change stage to">
              {['DRAFT','REVIEW','VALIDATED','ACTIVE','SUSPENDED','ARCHIVED'].map(s => <MenuItem key={s} value={s}>{s}</MenuItem>)}
            </Select>
          </FormControl>
          <Button variant="contained" size="small" disabled={!bulkStage || bulkSaving}
            startIcon={bulkSaving ? <CircularProgress size={14} /> : <SaveIcon />}
            onClick={async () => {
              setBulkSaving(true);
              try {
                const result = await goldenApi.bulkStage('CUSTOMER', selectedIds as string[], bulkStage);
                setSnack({ msg: `Updated ${result.updated} customer${result.updated !== 1 ? 's' : ''} to ${bulkStage}`, severity: 'success' });
                setSelectedIds([]); setBulkStage('');
                const data = await customersApi.list(); setCustomers(data.map(parseCustomer));
              } catch (e) { setSnack({ msg: `Bulk update failed: ${(e as Error).message}`, severity: 'error' }); }
              finally { setBulkSaving(false); }
            }}>Apply</Button>
          <Button size="small" onClick={() => setSelectedIds([])}>Clear</Button>
        </Card>
      )}

      <Card sx={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 400 }}>
        <DataGrid rows={filtered} columns={columns} loading={loading} pageSizeOptions={[10, 25, 50]}
          initialState={{ pagination: { paginationModel: { pageSize: 10 } } }}
          disableRowSelectionOnClick checkboxSelection
          rowSelectionModel={selectedIds} onRowSelectionModelChange={setSelectedIds}
          getRowHeight={() => 'auto'}
          getRowClassName={(params) => ['ARCHIVED', 'SUSPENDED'].includes(params.row.lifecycle_stage) ? 'row-deactivated' : ''}
          sx={{ flex: 1, border: 'none', '& .MuiDataGrid-row': { cursor: 'pointer', minHeight: '60px !important' }, '& .MuiDataGrid-cell': { py: 1.5, display: 'flex', alignItems: 'center' }, '& .row-deactivated': { opacity: 0.5, bgcolor: alpha('#9E9E9E', 0.06) } }}
          onRowClick={(params) => openView(params.row.id)} />
      </Card>

      {/* Detail Drawer */}
      <Drawer anchor="right" open={!!selectedCustomer} onClose={handleClose} PaperProps={{ sx: { width: { xs: '100%', md: 520 }, bgcolor: theme.palette.background.paper, p: 0 } }}>
        {selectedCustomer && (<Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
          <Box sx={{ p: 2.5, borderBottom: t => `1px solid ${alpha(t.palette.common.white, 0.06)}` }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1.5 }}>
              <StageChip stage={selectedCustomer.lifecycle_stage} />
              {selectedCustomer.customer_type && <Chip label={selectedCustomer.customer_type} size="small" variant="outlined" sx={{ fontSize: '0.6rem' }} />}
              {editing && <Chip label="Editing" size="small" color="warning" />}
              <Typography variant="caption" sx={{ ml: 'auto', color: fgMuted }}>MDM ID: {selectedCustomer.golden_id || 'Pending'}</Typography>
            </Box>
            {editing ? <TextField value={editFields?.legal_name ?? ''} onChange={(e) => ef('legal_name', e.target.value)} variant="standard" fullWidth sx={{ '& input': { fontWeight: 700, fontSize: '1.3rem' }, ...(aiChangedFields.has('legal_name') ? { '& input': { fontWeight: 700, fontSize: '1.3rem', color: '#AB47BC' } } : {}) }} /> : <Typography variant="h5" sx={{ fontWeight: 700 }}>{selectedCustomer.legal_name}</Typography>}
            {!editing && selectedCustomer.trade_name && <Typography variant="body2" sx={{ color: fgMuted, mt: 0.3 }}>{selectedCustomer.trade_name}</Typography>}
            {editing && <Alert severity="info" sx={{ mt: 1.5, py: 0, fontSize: '0.75rem' }}>Changes to legal name, identifiers (VAT, DUNS, Reg. No.), billing address, segment and type are sent for approval to their owner (Finance / Sales). Contact details are saved directly.</Alert>}
          </Box>

          <Box sx={{ flex: 1, overflow: 'auto', p: 2.5 }}>
            {/* DQ Gauges */}
            <Box sx={{ display: 'flex', gap: 3, mb: 3, justifyContent: 'center' }}>
              {[{ label: 'DQ Score', value: selectedCustomer.dq_score }, { label: 'Completeness', value: selectedCustomer.completeness }].map(({ label, value }) => (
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
            {dqRules.length > 0 && (
              <Box sx={{ mt: -1.5, mb: 3, textAlign: 'center' }}>
                {failedRules.length === 0 ? (
                  <Typography variant="caption" sx={{ color: '#66BB6A' }}>All {dqRules.length} quality rules passed</Typography>
                ) : (
                  <>
                    <Typography variant="caption" sx={{ display: 'block', color: fgMuted, mb: 0.5 }}>
                      {dqRules.length - failedRules.length} of {dqRules.length} quality rules passed · blocking rules weigh 3×, warnings 1×
                    </Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, justifyContent: 'center' }}>
                      {failedRules.map(r => (
                        <Chip key={r.rule_code} size="small" icon={<WarningAmberIcon />}
                          label={`${r.rule_name} (${r.severity === 'ERROR' ? 'blocking' : 'warning'})`}
                          sx={{ fontSize: '0.68rem', bgcolor: alpha(r.severity === 'ERROR' ? '#EF5350' : '#FFA726', 0.12), color: r.severity === 'ERROR' ? '#EF5350' : '#FFA726', '& .MuiChip-icon': { color: 'inherit' } }} />
                      ))}
                    </Box>
                  </>
                )}
              </Box>
            )}

            {/* Identification */}
            <Typography variant="overline" sx={{ color: fgMuted }}>Identification</Typography>
            <Box sx={{ mt: 1, mb: 2 }}>
              {editing ? (<Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <TextField size="small" label="VAT Number" value={editFields?.tax_id ?? ''} onChange={(e) => ef('tax_id', e.target.value)} fullWidth sx={aiSx('tax_id')} />
                <TextField size="small" label="DUNS" value={editFields?.duns_number ?? ''} onChange={(e) => ef('duns_number', e.target.value)} fullWidth sx={aiSx('duns_number')} />
                <TextField size="small" label="Registration No." value={editFields?.siren ?? ''} onChange={(e) => ef('siren', e.target.value)} fullWidth sx={aiSx('siren')} />
                <FormControl size="small" fullWidth sx={aiSx('customer_type')}><InputLabel>Type</InputLabel><Select value={editFields?.customer_type ?? ''} label="Type" onChange={(e) => ef('customer_type', e.target.value)}><MenuItem value="ENTERPRISE">Enterprise</MenuItem><MenuItem value="SMB">SMB</MenuItem><MenuItem value="PROSPECT">Prospect</MenuItem><MenuItem value="PUBLIC_SECTOR">Public Sector</MenuItem></Select></FormControl>
                <FormControl size="small" fullWidth sx={aiSx('segment')}><InputLabel>Segment</InputLabel><Select value={editFields?.segment ?? ''} label="Segment" onChange={(e) => ef('segment', e.target.value)}><MenuItem value="OFFICE">Office</MenuItem><MenuItem value="INDUSTRIAL">Industrial</MenuItem><MenuItem value="HOSPITALITY">Hospitality</MenuItem><MenuItem value="HEALTHCARE">Healthcare</MenuItem><MenuItem value="EDUCATION">Education</MenuItem><MenuItem value="GOVERNMENT">Government</MenuItem><MenuItem value="OTHER">Other</MenuItem></Select></FormControl>
                <TextField size="small" label="Industry Code" value={editFields?.industry_code ?? ''} onChange={(e) => ef('industry_code', e.target.value)} fullWidth sx={aiSx('industry_code')} />
              </Box>) : (
                [['Source', `${selectedCustomer.source_system} / ${selectedCustomer.source_id}`], ['VAT Number', selectedCustomer.tax_id], ['DUNS', selectedCustomer.duns_number], ['Registration No.', selectedCustomer.siren], ['Type', selectedCustomer.customer_type], ['Segment', selectedCustomer.segment], ['Industry', selectedCustomer.industry_code]]
                  .map(([label, value]) => value && (<Box key={label as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="body2" sx={{ color: fgMuted }}>{label}</Typography><Typography variant="body2" sx={{ fontWeight: 500 }}>{value}</Typography></Box>))
              )}
            </Box>

            {/* Contact & Address */}
            <Typography variant="overline" sx={{ color: fgMuted }}>Contact & Address</Typography>
            <Box sx={{ mt: 1, mb: 2 }}>
              {editing ? (<Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                <TextField size="small" label="Address" value={editFields?.address_line1 ?? ''} onChange={(e) => ef('address_line1', e.target.value)} fullWidth sx={aiSx('address_line1')} />
                <Box sx={{ display: 'flex', gap: 1 }}><TextField size="small" label="City" value={editFields?.city ?? ''} onChange={(e) => ef('city', e.target.value)} sx={[{ flex: 1 }, aiChangedFields.has('city') && aiHighlight]} /><TextField size="small" label="Postal Code" value={editFields?.postal_code ?? ''} onChange={(e) => ef('postal_code', e.target.value)} sx={[{ width: 120 }, aiChangedFields.has('postal_code') && aiHighlight]} /></Box>
                <FormControl size="small" fullWidth sx={aiSx('country_code')}><InputLabel>Country</InputLabel><Select value={editFields?.country_code ?? ''} label="Country" onChange={(e) => ef('country_code', e.target.value)}>{COUNTRY_CODES.map(c => <MenuItem key={c.code} value={c.code}>{c.code} — {c.name}</MenuItem>)}</Select></FormControl>
                <TextField size="small" label="Phone" placeholder="+33 1 23 45 67 89" value={editFields?.phone ?? ''} onChange={(e) => ef('phone', e.target.value)} fullWidth error={!!(editFields?.phone && !/^\+?[\d\s\-().]{7,20}$/.test(editFields.phone))} helperText={editFields?.phone && !/^\+?[\d\s\-().]{7,20}$/.test(editFields.phone) ? 'Invalid phone format' : ''} sx={aiSx('phone')} />
                <TextField size="small" label="Email" value={editFields?.email ?? ''} onChange={(e) => ef('email', e.target.value)} fullWidth sx={aiSx('email')} />
                <TextField size="small" label="Website" value={editFields?.website ?? ''} onChange={(e) => ef('website', e.target.value)} fullWidth sx={aiSx('website')} />
              </Box>) : (
                [['Address', selectedCustomer.address_line1], ['City', selectedCustomer.city], ['Postal Code', selectedCustomer.postal_code], ['Country', selectedCustomer.country_code], ['Phone', selectedCustomer.phone], ['Email', selectedCustomer.email], ['Website', selectedCustomer.website]]
                  .map(([label, value]) => value && (<Box key={label as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.75, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="body2" sx={{ color: fgMuted }}>{label}</Typography><Typography variant="body2" sx={{ fontWeight: 500 }}>{value}</Typography></Box>))
              )}
            </Box>

            {/* Extended Attributes */}
            {selectedCustomer.extended_attrs && Object.keys(selectedCustomer.extended_attrs).length > 0 && (
              <Box sx={{ mb: 2 }}>
                <Typography variant="overline" sx={{ color: fgMuted }}>Extended Attributes</Typography>
                <Box sx={{ mt: 1 }}>{Object.entries(selectedCustomer.extended_attrs).map(([key, value]) => (<Box key={key} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="body2" sx={{ color: fgMuted }}>{key.replace(/_/g, ' ')}</Typography><Typography variant="body2">{String(value)}</Typography></Box>))}</Box>
              </Box>
            )}

            {/* Source */}
            <Typography variant="overline" sx={{ color: fgMuted }}>Timestamps</Typography>
            <Box sx={{ mt: 0.5 }}>
              {[['Created', new Date(selectedCustomer.created_at).toLocaleString()], ['Updated', new Date(selectedCustomer.updated_at).toLocaleString()]].map(([l, v]) => (<Box key={l} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.5, borderBottom: `1px solid ${dividerColor}` }}><Typography variant="caption" sx={{ color: fgMuted }}>{l}</Typography><Typography variant="caption">{v}</Typography></Box>))}
            </Box>
          </Box>

          <Box sx={{ p: 2, borderTop: t => `1px solid ${alpha(t.palette.common.white, 0.06)}`, display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            {editing ? (<>
              <Button onClick={handleCancelEdit} disabled={saving}>Cancel</Button>
              <Button variant="contained" startIcon={saving ? <CircularProgress size={16} /> : <SaveIcon />} onClick={handleSave} color="success" disabled={saving} sx={{ ml: 'auto' }}>Save</Button>
            </>) : (<>
              {canEdit && <Button color="warning" size="small" startIcon={<ArchiveIcon />} onClick={handleDeactivate} disabled={saving}>Deactivate</Button>}
              {currentUser?.role === 'ADMIN' && <Button color="error" size="small" startIcon={<DeleteIcon />} onClick={handleDelete} disabled={saving}>Delete</Button>}
              {canEdit && <Button size="small" startIcon={<ContentCopyIcon />} onClick={() => { setCreateForm({ ...customerToEditable(selectedCustomer), source_system: selectedCustomer.source_system || '', source_id: `${selectedCustomer.source_id || ''}-COPY` }); setCreateErrors({}); setDialogOpen(true); setSelectedCustomer(null); setEditing(false); setEditFields(null); }} sx={{ color: '#FFA726' }}>Duplicate</Button>}
              {canEdit && <Button size="small" startIcon={aiLoading ? <CircularProgress size={14} /> : <AutoFixHighIcon />} onClick={handleRemediate} disabled={aiLoading} sx={{ color: '#AB47BC' }}>AI Remediate</Button>}
              {canEdit && <Button variant="contained" size="small" startIcon={<EditIcon />} onClick={handleEdit} sx={{ ml: 'auto' }}>Edit</Button>}
            </>)}
          </Box>
        </Box>)}
      </Drawer>

      {/* Create Dialog */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>Create New Customer</DialogTitle>
        <DialogContent dividers>
          {duplicates.length > 0 && (
            <Alert severity="warning" icon={<WarningAmberIcon />} sx={{ mb: 2, bgcolor: alpha('#FFA726', 0.08) }}>
              <Typography variant="subtitle2" sx={{ mb: 0.5 }}>Potential duplicates detected</Typography>
              {duplicates.map(d => <Typography key={d.id} variant="caption" display="block">{d.name} ({d.source}) — {d.score}% match</Typography>)}
            </Alert>
          )}
          <Grid container spacing={2} sx={{ mt: 0.5 }}>
            <Grid size={{ xs: 12 }}><Typography variant="overline" sx={{ color: fgMuted }}>Source (required)</Typography></Grid>
            <Grid size={{ xs: 12, md: 6 }}>
              <FormControl fullWidth error={!!createErrors.source_system} required><InputLabel>Source System</InputLabel>
                <Select value={createForm.source_system} label="Source System" onChange={(e) => cf('source_system', e.target.value)}>
                  <MenuItem value="SAP_FR">SAP FR</MenuItem><MenuItem value="SAP_UK">SAP UK</MenuItem><MenuItem value="SAP_DE">SAP DE</MenuItem>
                  <MenuItem value="CRM_UK">CRM UK</MenuItem><MenuItem value="WEB_FR">Web FR</MenuItem><MenuItem value="MANUAL">Manual Entry</MenuItem>
                </Select>
                {createErrors.source_system && <Typography variant="caption" color="error">{createErrors.source_system}</Typography>}
              </FormControl>
            </Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth label="Source ID" required value={createForm.source_id} onChange={(e) => cf('source_id', e.target.value)} error={!!createErrors.source_id} helperText={createErrors.source_id} placeholder="e.g. CUST-FR-011" /></Grid>
            <Grid size={{ xs: 12 }}><Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}><Typography variant="overline" sx={{ color: fgMuted, mt: 1 }}>Identity</Typography><Button size="small" startIcon={suggesting ? <CircularProgress size={14} /> : <AutoFixHighIcon />} onClick={aiSuggestCustomer} disabled={suggesting || !createForm.legal_name.trim()} sx={{ color: '#AB47BC', fontSize: '0.7rem' }}>AI Suggest</Button></Box></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth label="Legal Name" required value={createForm.legal_name} onChange={(e) => cf('legal_name', e.target.value)} error={!!createErrors.legal_name} helperText={createErrors.legal_name} /></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth label="Trade Name" value={createForm.trade_name} onChange={(e) => cf('trade_name', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="VAT Number" value={createForm.tax_id} onChange={(e) => cf('tax_id', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="DUNS" value={createForm.duns_number} onChange={(e) => cf('duns_number', e.target.value)} error={!!createErrors.duns_number} helperText={createErrors.duns_number} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="Registration No." value={createForm.siren} onChange={(e) => cf('siren', e.target.value)} error={!!createErrors.siren} helperText={createErrors.siren} /></Grid>
            <Grid size={{ xs: 12 }}><Typography variant="overline" sx={{ color: fgMuted, mt: 1 }}>Address</Typography></Grid>
            <Grid size={{ xs: 12 }}><TextField fullWidth label="Address Line 1" value={createForm.address_line1} onChange={(e) => cf('address_line1', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="City" value={createForm.city} onChange={(e) => cf('city', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><TextField fullWidth label="Postal Code" value={createForm.postal_code} onChange={(e) => cf('postal_code', e.target.value)} /></Grid>
            <Grid size={{ xs: 12, md: 4 }}><FormControl fullWidth><InputLabel>Country</InputLabel><Select value={createForm.country_code} label="Country" onChange={(e) => cf('country_code', e.target.value)}>{COUNTRY_CODES.map(c => <MenuItem key={c.code} value={c.code}>{c.code} — {c.name}</MenuItem>)}</Select></FormControl></Grid>
            <Grid size={{ xs: 12 }}><Typography variant="overline" sx={{ color: fgMuted, mt: 1 }}>Contact</Typography></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth label="Phone" placeholder="+33 1 23 45 67 89" value={createForm.phone} onChange={(e) => cf('phone', e.target.value)} error={!!createErrors.phone} helperText={createErrors.phone} /></Grid>
            <Grid size={{ xs: 12, md: 6 }}><TextField fullWidth label="Email" value={createForm.email} onChange={(e) => cf('email', e.target.value)} error={!!createErrors.email} helperText={createErrors.email} /></Grid>
            <Grid size={{ xs: 12 }}><Typography variant="overline" sx={{ color: fgMuted, mt: 1 }}>Classification</Typography></Grid>
            <Grid size={{ xs: 12, md: 6 }}><FormControl fullWidth><InputLabel>Customer Type</InputLabel><Select value={createForm.customer_type} label="Customer Type" onChange={(e) => cf('customer_type', e.target.value)}>
              <MenuItem value="ENTERPRISE">Enterprise</MenuItem><MenuItem value="SMB">SMB</MenuItem><MenuItem value="PROSPECT">Prospect</MenuItem><MenuItem value="PUBLIC_SECTOR">Public Sector</MenuItem>
            </Select></FormControl></Grid>
            <Grid size={{ xs: 12, md: 6 }}><FormControl fullWidth><InputLabel>Segment</InputLabel><Select value={createForm.segment} label="Segment" onChange={(e) => cf('segment', e.target.value)}>
              <MenuItem value="OFFICE">Office</MenuItem><MenuItem value="INDUSTRIAL">Industrial</MenuItem><MenuItem value="HOSPITALITY">Hospitality</MenuItem><MenuItem value="HEALTHCARE">Healthcare</MenuItem>
            </Select></FormControl></Grid>
          </Grid>
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'space-between', px: 3 }}>
          
          <Box><Button onClick={() => setDialogOpen(false)} disabled={saving}>Cancel</Button><Button variant="contained" onClick={handleCreate} startIcon={saving ? <CircularProgress size={16} /> : <AddIcon />} disabled={saving}>Create Customer</Button></Box>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!snack} autoHideDuration={4000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        <Alert severity={snack?.severity ?? 'success'} onClose={() => setSnack(null)} variant="filled">{snack?.msg}</Alert>
      </Snackbar>
      </>}
    </Box>
  );
}
