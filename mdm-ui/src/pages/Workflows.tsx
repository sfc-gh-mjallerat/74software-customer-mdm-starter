import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box, Typography, Card, CardContent, Chip, alpha, Button, Avatar, Tooltip, useTheme,
  Snackbar, Alert, Dialog, DialogTitle, DialogContent, DialogActions, TextField, CircularProgress,
  Tabs, Tab, InputAdornment, IconButton,
} from '@mui/material';
import { DataGrid, type GridColDef } from '@mui/x-data-grid';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import SearchIcon from '@mui/icons-material/Search';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import EditNoteIcon from '@mui/icons-material/EditNote';
import MergeIcon from '@mui/icons-material/MergeType';
import ArchiveIcon from '@mui/icons-material/Archive';
import { workflowApi } from '../api/client';
import { WORKFLOW_TYPES, STAGE_COLORS, getWorkflowStages } from '../types/models';
import type { WorkflowInstance } from '../types/models';
import { useUser } from '../context/UserContext';

const priorityColor: Record<string, string> = { HIGH: '#EF5350', MEDIUM: '#FFA726', LOW: '#66BB6A' };

const WORKFLOW_META: Record<string, { label: string; description: string; icon: React.ReactNode; color: string }> = {
  ONBOARDING:   { label: 'Onboarding',    description: 'New entity creation through approval stages',           icon: <AddCircleOutlineIcon />, color: '#42A5F5' },
  ENRICHMENT:   { label: 'Data Update',    description: 'Complete or correct data on existing records',          icon: <EditNoteIcon />,         color: '#AB47BC' },
  MERGE:        { label: 'Merge',          description: 'Combine duplicate records into a single golden record', icon: <MergeIcon />,            color: '#FFA726' },
  DEACTIVATION: { label: 'Deactivation',   description: 'Retire or archive an entity that is no longer active',  icon: <ArchiveIcon />,          color: '#EF5350' },
};

export default function Workflows() {
  const { canEdit } = useUser();
  const theme = useTheme();
  const [workflows, setWorkflows] = useState<WorkflowInstance[]>([]);
  const [loading, setLoading] = useState(true);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'warning' | 'error' } | null>(null);
  const [rejectDialog, setRejectDialog] = useState<WorkflowInstance | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState(0);
  const [searchCustomer, setSearchCustomer] = useState('');
  const [searchProduct, setSearchProduct] = useState('');

  const fetchWorkflows = useCallback(async () => {
    try { setLoading(true); const data = await workflowApi.list(); setWorkflows(data); }
    catch (e) { setSnack({ msg: `Failed to load: ${(e as Error).message}`, severity: 'error' }); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { fetchWorkflows(); }, [fetchWorkflows]);

  const customerWfs = useMemo(() => workflows.filter(w => w.entity_type === 'CUSTOMER'), [workflows]);
  const productWfs = useMemo(() => workflows.filter(w => w.entity_type === 'PRODUCT'), [workflows]);

  const filterWfs = useCallback((list: WorkflowInstance[], search: string) => {
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(w =>
      (w.entity_name || '').toLowerCase().includes(q)
      || (WORKFLOW_META[w.workflow_type]?.label || w.workflow_type).toLowerCase().includes(q)
      || (w.current_stage || '').toLowerCase().includes(q)
      || (w.assigned_to || '').toLowerCase().includes(q)
      || (w.priority || '').toLowerCase().includes(q)
    );
  }, []);

  const filteredCustomers = useMemo(() => filterWfs(customerWfs, searchCustomer), [filterWfs, customerWfs, searchCustomer]);
  const filteredProducts = useMemo(() => filterWfs(productWfs, searchProduct), [filterWfs, productWfs, searchProduct]);
  const currentList = tab === 0 ? filteredCustomers : filteredProducts;
  const currentSearch = tab === 0 ? searchCustomer : searchProduct;
  const setCurrentSearch = tab === 0 ? setSearchCustomer : setSearchProduct;

  const handleApprove = async (wf: WorkflowInstance) => {
    try {
      setSaving(true);
      const result = await workflowApi.advance(wf.id, 'APPROVE', 'Approved via UI') as unknown as { new_stage: string; terminal: boolean };
      setSnack({ msg: `${wf.entity_name}: ${wf.current_stage} → ${result.new_stage}${result.terminal ? ' (completed)' : ''}`, severity: 'success' });
      await fetchWorkflows();
    } catch (e) { setSnack({ msg: `Approve failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };

  const confirmReject = async () => {
    if (!rejectDialog) return;
    try {
      setSaving(true);
      await workflowApi.advance(rejectDialog.id, 'REJECT', rejectReason);
      setSnack({ msg: `${rejectDialog.entity_name} rejected → DRAFT`, severity: 'warning' });
      setRejectDialog(null); setRejectReason('');
      await fetchWorkflows();
    } catch (e) { setSnack({ msg: `Reject failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };

  const columns: GridColDef<WorkflowInstance>[] = [
    { field: 'entity_name', headerName: 'Entity', flex: 1, minWidth: 130, renderCell: (p) => (
      <Box>
        <Typography variant="body2" sx={{ fontWeight: 500, color: theme.palette.text.primary, fontSize: '0.85rem' }}>{p.value}</Typography>
      </Box>
    )},
    { field: 'workflow_type', headerName: 'Type', width: 120, renderCell: (p) => {
      const meta = WORKFLOW_META[p.value] || { label: p.value, color: '#78909C', icon: null };
      return (
        <Chip
          icon={<Box sx={{ display: 'flex', color: meta.color, '& svg': { fontSize: '0.9rem' } }}>{meta.icon}</Box>}
          label={meta.label}
          size="small"
          sx={{ fontSize: '0.7rem', bgcolor: alpha(meta.color, 0.12), color: meta.color, fontWeight: 600 }}
        />
      );
    }},
    { field: 'current_stage', headerName: 'Progress', flex: 2.5, minWidth: 310, renderCell: (p) => {
      const stages = getWorkflowStages(p.row.entity_type, p.row.workflow_type);
      const currentIdx = stages.indexOf(p.row.current_stage);
      const wfColor = WORKFLOW_META[p.row.workflow_type]?.color || '#78909C';
      return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.2, py: 0.5, width: '100%' }}>
          {stages.map((s, i) => {
            const isCurrent = s === p.row.current_stage;
            const isPast = i < currentIdx;
            const isLast = i === stages.length - 1;
            const stepColor = STAGE_COLORS[s] || '#78909C';
            return (
              <Box key={s} sx={{ display: 'flex', alignItems: 'center', gap: 0.2 }}>
                <Tooltip title={`${s}${isLast ? ' (goal)' : ''}${isCurrent ? ' — current' : ''}`}>
                  <Box sx={{
                    display: 'flex', alignItems: 'center', gap: 0.5,
                    px: 1, py: 0.3, borderRadius: 1,
                    bgcolor: isCurrent ? alpha(stepColor, 0.2) : isPast ? alpha(stepColor, 0.08) : alpha(theme.palette.text.disabled, 0.04),
                    border: isCurrent ? `1.5px solid ${stepColor}` : isPast ? `1px solid ${alpha(stepColor, 0.2)}` : `1px solid ${alpha(theme.palette.text.disabled, 0.08)}`,
                  }}>
                    {isPast && <CheckCircleIcon sx={{ fontSize: 11, color: alpha(stepColor, 0.6) }} />}
                    <Typography variant="caption" sx={{
                      fontSize: '0.62rem', fontWeight: isCurrent ? 700 : 400, lineHeight: 1,
                      color: isCurrent ? stepColor : isPast ? alpha(stepColor, 0.7) : theme.palette.text.disabled,
                    }}>{s}</Typography>
                  </Box>
                </Tooltip>
                {i < stages.length - 1 && (
                  <Box sx={{
                    width: 12, height: 2, borderRadius: 1,
                    bgcolor: isPast ? alpha(wfColor, 0.4) : alpha(theme.palette.divider, 0.5),
                  }} />
                )}
              </Box>
            );
          })}
        </Box>
      );
    }},
    { field: 'priority', headerName: 'Priority', width: 90, renderCell: (p) => (
      <Chip label={p.value} size="small" sx={{ fontSize: '0.7rem', bgcolor: alpha(priorityColor[p.value] || '#78909C', 0.15), color: priorityColor[p.value] || '#78909C' }} />
    )},
    { field: 'assigned_to', headerName: 'Assigned To', width: 140, renderCell: (p) => (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Avatar sx={{ width: 24, height: 24, fontSize: '0.65rem', bgcolor: theme.palette.info.main }}>
          {p.value?.split('@')[0]?.split('.').map((n: string) => n[0]?.toUpperCase()).join('') ?? '?'}
        </Avatar>
        <Typography variant="caption">{p.value?.split('@')[0]?.replace('.', ' ') ?? p.value}</Typography>
      </Box>
    )},
    { field: 'created_at', headerName: 'Created', width: 100, renderCell: (p) => new Date(p.value).toLocaleDateString() },
    { field: 'actions', headerName: 'Actions', width: 100, sortable: false, renderCell: (p) => (
      <Box sx={{ display: 'flex', gap: 0.5 }}>
        {canEdit && <Tooltip title="Approve (advance stage)"><span>
          <IconButton size="small" color="success"
            onClick={(e) => { e.stopPropagation(); handleApprove(p.row); }} disabled={saving}><CheckCircleIcon fontSize="small" /></IconButton>
        </span></Tooltip>}
        {canEdit && <Tooltip title="Reject (back to DRAFT)"><span>
          <IconButton size="small" color="error"
            onClick={(e) => { e.stopPropagation(); setRejectDialog(p.row); setRejectReason(''); }} disabled={saving}><CancelIcon fontSize="small" /></IconButton>
        </span></Tooltip>}
      </Box>
    )},
  ];

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Box><Typography variant="h4" gutterBottom>Workflow Queue</Typography><Typography variant="subtitle1">{workflows.length} active workflows {loading && <CircularProgress size={14} sx={{ ml: 1 }} />}</Typography></Box>
      </Box>

      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)}>
          <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Customers<Chip size="small" label={customerWfs.length} color="primary" sx={{ height: 18, fontSize: '0.65rem' }} /></Box>} />
          <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Products<Chip size="small" label={productWfs.length} color="primary" sx={{ height: 18, fontSize: '0.65rem' }} /></Box>} />
        </Tabs>
      </Box>

      <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
        {WORKFLOW_TYPES.map(type => {
          const meta = WORKFLOW_META[type];
          const count = currentList.filter(w => w.workflow_type === type).length;
          return (
            <Card key={type} sx={{ flex: 1, borderLeft: `3px solid ${meta.color}` }}>
              <CardContent sx={{ py: 1.5, px: 2, '&:last-child': { pb: 1.5 } }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                  <Box sx={{ color: meta.color, display: 'flex', '& svg': { fontSize: '1.1rem' } }}>{meta.icon}</Box>
                  <Typography variant="h5" sx={{ fontWeight: 700 }}>{count}</Typography>
                </Box>
                <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.8rem', mb: 0.25 }}>{meta.label}</Typography>
                <Typography variant="caption" sx={{ color: theme.palette.text.secondary, fontSize: '0.65rem', lineHeight: 1.3, display: 'block' }}>{meta.description}</Typography>
              </CardContent>
            </Card>
          );
        })}
      </Box>

      <TextField
        size="small"
        placeholder={`Search ${tab === 0 ? 'customer' : 'product'} workflows...`}
        value={currentSearch}
        onChange={(e) => setCurrentSearch(e.target.value)}
        sx={{ mb: 2, width: 360 }}
        slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
      />

      <Card><DataGrid rows={currentList} columns={columns} loading={loading} pageSizeOptions={[10, 25]} initialState={{ pagination: { paginationModel: { pageSize: 10 } } }} disableRowSelectionOnClick getRowHeight={() => 'auto'} sx={{ border: 'none', '& .MuiDataGrid-cell': { display: 'flex', alignItems: 'center', py: 1.5, minHeight: 60 } }} /></Card>
      <Dialog open={!!rejectDialog} onClose={() => setRejectDialog(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Reject Workflow</DialogTitle>
        <DialogContent><Typography variant="body2" sx={{ mb: 2 }}>Rejecting <strong>{rejectDialog?.entity_name}</strong> → DRAFT. Provide a reason.</Typography><TextField fullWidth multiline rows={2} label="Reason" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} required /></DialogContent>
        <DialogActions><Button onClick={() => setRejectDialog(null)} disabled={saving}>Cancel</Button><Button variant="contained" color="error" onClick={confirmReject} disabled={!rejectReason.trim() || saving} startIcon={saving ? <CircularProgress size={16} /> : <CancelIcon />}>Reject</Button></DialogActions>
      </Dialog>
      <Snackbar open={!!snack} autoHideDuration={3000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}><Alert severity={snack?.severity ?? 'success'} onClose={() => setSnack(null)} variant="filled">{snack?.msg}</Alert></Snackbar>
    </Box>
  );
}
