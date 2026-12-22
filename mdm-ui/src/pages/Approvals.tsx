import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box, Typography, Card, CardContent, Chip, Button, TextField, MenuItem, Grid2 as Grid, Alert, Snackbar, Tabs, Tab,
  Table, TableHead, TableRow, TableCell, TableBody, Dialog, DialogTitle, DialogContent, DialogActions, Autocomplete, alpha,
  IconButton, Tooltip,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import SendIcon from '@mui/icons-material/Send';
import { axwayApi, SYSTEM_LABEL, fmtDate, type ChangeRequest, type GovernedField, type SyncEvent } from '../api/axway';
import { customersApi } from '../api/client';
import type { Customer } from '../types/models';
import { useUser } from '../context/UserContext';
import { useBrand } from '../config/BrandContext';
import PageHeader from '../components/common/PageHeader';
import PageIcon from '@mui/icons-material/FactCheck';

const STATUS_COLOR: Record<ChangeRequest['status'], string> = { PENDING: '#ED6C02', APPROVED: '#2E7D32', REJECTED: '#C62828' };
const ROLE_COLOR: Record<ChangeRequest['approver_role'], string> = { FINANCE: '#1565C0', SALES: '#00897B' };

const EVENT_LABEL: Record<string, string> = {
  GOLDEN_ID_RETURNED: 'Golden ID returned',
  GOLDEN_RECORD_CREATED: 'Golden Record created',
  CHANGE_PUBLISHED: 'Approved change published',
  CHANGE_REJECTED: 'Rejected — original value restored',
};

export default function Approvals() {
  const brand = useBrand();
  const { currentUser } = useUser();
  const approvalRole = brand.users.find(u => u.email === currentUser?.email)?.approval_role ?? null;

  const [tab, setTab] = useState(0);
  const [requests, setRequests] = useState<ChangeRequest[]>([]);
  const [events, setEvents] = useState<SyncEvent[]>([]);
  const [fields, setFields] = useState<GovernedField[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [form, setForm] = useState<{ customer: Customer | null; field: string; value: string; source: string }>({ customer: null, field: 'extended_attrs.company_size', value: '', source: 'SFDC_AXWAY' });
  const [rejecting, setRejecting] = useState<ChangeRequest | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'warning' | 'error' } | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, e, f, c] = await Promise.all([axwayApi.changeRequests(), axwayApi.syncEvents(), axwayApi.fields(), customersApi.list()]);
      setRequests(r); setEvents(e); setFields(f); setCustomers(c.filter(x => x.golden_id));
    } catch (err) { setSnack({ msg: (err as Error).message, severity: 'error' }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const canDecide = (cr: ChangeRequest) => approvalRole === 'ALL' || approvalRole === cr.approver_role;
  const pending = useMemo(() => requests.filter(r => r.status === 'PENDING'), [requests]);
  const selectedField = fields.find(x => x.field === form.field);

  const currentValue = (c: Customer | null, field: string): string => {
    if (!c) return '';
    if (field.startsWith('extended_attrs.')) return String((c.extended_attrs as Record<string, unknown> | undefined)?.[field.slice(15)] ?? '');
    return String((c as unknown as Record<string, unknown>)[field] ?? '');
  };

  const submit = async () => {
    if (!form.customer) return;
    setBusy(true);
    try {
      const cr = await axwayApi.requestChange({ customer_id: form.customer.id, field_name: form.field, new_value: form.value, source_system: form.source });
      setSnack({ msg: `${cr.field_label} change on ${form.customer.legal_name} sent to ${cr.approver_role === 'FINANCE' ? 'Finance' : 'Sales'} for approval`, severity: 'success' });
      setForm(p => ({ ...p, value: '' }));
      await load();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setBusy(false); }
  };

  const decide = async (cr: ChangeRequest, decision: 'APPROVE' | 'REJECT', why?: string) => {
    setBusy(true);
    try {
      await axwayApi.decideChange(cr.id, decision, why);
      setSnack({
        msg: decision === 'APPROVE'
          ? `${cr.field_label} updated on ${cr.golden_id} — published to Workday`
          : `${cr.field_label} change rejected — ${SYSTEM_LABEL[cr.source_system] ?? cr.source_system} notified to restore "${cr.old_value}"`,
        severity: decision === 'APPROVE' ? 'success' : 'warning',
      });
      setRejecting(null); setComment('');
      await load();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setBusy(false); }
  };

  return (
    <Box>
      <PageHeader eyebrow="Governance" title="Change Approvals" icon={<PageIcon />} subtitle={<>Updates raised in Salesforce are held in the MDM until the owning team approves them: Account Name and legal identifiers by Finance, Company Size and commercial fields by Sales.
        Approved changes are published to Workday; rejected changes are sent back to Salesforce with the original value.</>} />

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
        <Tab label={`Approvals${pending.length ? ` (${pending.length})` : ''}`} />
        <Tab label="Simulate a Salesforce update" />
        <Tab label={`Sync log (${events.length})`} />
      </Tabs>

      {tab === 0 && (
        <Card variant="outlined"><CardContent>
          <Box sx={{ overflowX: 'auto' }}><Table size="small">
            <TableHead><TableRow>
              <TableCell>Account</TableCell><TableCell>Field</TableCell><TableCell>Current → Proposed</TableCell><TableCell>Approver</TableCell>
              <TableCell>Requested</TableCell><TableCell>Modified by / date</TableCell><TableCell>Status</TableCell><TableCell align="right">Decision</TableCell>
            </TableRow></TableHead>
            <TableBody>
              {requests.map(cr => (
                <TableRow key={cr.id} hover>
                  <TableCell sx={{ minWidth: 150 }}><b>{cr.customer_name}</b><br /><Typography variant="caption" color="text.secondary">{cr.golden_id} · {cr.country_code} · {cr.region}</Typography></TableCell>
                  <TableCell>{cr.field_label}</TableCell>
                  <TableCell sx={{ minWidth: 150 }}><span style={{ textDecoration: cr.status === 'APPROVED' ? 'line-through' : undefined }}>{cr.old_value ?? '—'}</span> → <b>{cr.new_value ?? '—'}</b></TableCell>
                  <TableCell><Chip size="small" label={cr.approver_role === 'FINANCE' ? 'Finance' : 'Sales'} sx={{ bgcolor: alpha(ROLE_COLOR[cr.approver_role], 0.12), color: ROLE_COLOR[cr.approver_role], fontWeight: 600 }} /></TableCell>
                  <TableCell><Typography variant="caption">{SYSTEM_LABEL[cr.source_system] ?? cr.source_system}<br />{cr.requested_by.split('@')[0]}<br />{fmtDate(cr.requested_at)}</Typography></TableCell>
                  <TableCell><Typography variant="caption">{cr.decided_by ? cr.decided_by.split('@')[0] : '—'}<br />{fmtDate(cr.decided_at)}</Typography></TableCell>
                  <TableCell><Chip size="small" label={cr.status} sx={{ bgcolor: alpha(STATUS_COLOR[cr.status], 0.12), color: STATUS_COLOR[cr.status] }} />
                    {cr.decision_comment && <Typography variant="caption" display="block" color="text.secondary">{cr.decision_comment}</Typography>}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    {cr.status === 'PENDING' && (canDecide(cr) ? (
                      <>
                        <Tooltip title="Approve"><span><IconButton size="small" color="success" disabled={busy} onClick={() => decide(cr, 'APPROVE')}><CheckCircleIcon /></IconButton></span></Tooltip>
                        <Tooltip title="Reject"><span><IconButton size="small" color="error" disabled={busy} onClick={() => setRejecting(cr)}><CancelIcon /></IconButton></span></Tooltip>
                      </>
                    ) : (
                      <Typography variant="caption" color="text.secondary">Awaiting {cr.approver_role === 'FINANCE' ? 'Finance' : 'Sales'}</Typography>
                    ))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></Box>
        </CardContent></Card>
      )}

      {tab === 1 && (
        <Card variant="outlined"><CardContent>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, md: 5 }}>
              <Autocomplete options={customers} value={form.customer} onChange={(_, v) => setForm(p => ({ ...p, customer: v }))}
                getOptionLabel={c => `${c.legal_name} (${c.golden_id} · ${c.source_system})`}
                renderInput={params => <TextField {...params} size="small" label="Account (Golden Record)" />} />
            </Grid>
            <Grid size={{ xs: 12, md: 3 }}>
              <TextField select fullWidth size="small" label="Field" value={form.field} onChange={e => setForm(p => ({ ...p, field: e.target.value }))}>
                {fields.map(x => <MenuItem key={x.field} value={x.field}>{x.label} — {x.approver === 'FINANCE' ? 'Finance' : 'Sales'}</MenuItem>)}
              </TextField>
            </Grid>
            <Grid size={{ xs: 12, md: 2 }}>
              <TextField select fullWidth size="small" label="Raised in" value={form.source} onChange={e => setForm(p => ({ ...p, source: e.target.value }))}>
                <MenuItem value="SFDC_AXWAY">Salesforce Axway</MenuItem>
                <MenuItem value="SFDC_SBS">Salesforce SBS</MenuItem>
              </TextField>
            </Grid>
            <Grid size={{ xs: 12, md: 2 }}>
              <TextField fullWidth size="small" label="New value" value={form.value} onChange={e => setForm(p => ({ ...p, value: e.target.value }))} />
            </Grid>
          </Grid>
          {form.customer && (
            <Alert severity="info" sx={{ mt: 2 }}>
              Current {selectedField?.label}: <b>{currentValue(form.customer, form.field) || '—'}</b> · this change will be routed to <b>{selectedField?.approver === 'FINANCE' ? 'Finance' : 'Sales'}</b>
            </Alert>
          )}
          <Button variant="contained" startIcon={<SendIcon />} sx={{ mt: 2 }} disabled={busy || !form.customer || !form.value} onClick={submit}>Send update to MDM</Button>
        </CardContent></Card>
      )}

      {tab === 2 && (
        <Card variant="outlined"><CardContent>
          <Alert severity="info" sx={{ mb: 2 }}>Outbound messages are simulated in this demo: they show what would be sent to each system, without calling Salesforce or Workday.</Alert>
          <Box sx={{ overflowX: 'auto' }}><Table size="small">
            <TableHead><TableRow>
              <TableCell>When</TableCell><TableCell>Target</TableCell><TableCell>Event</TableCell><TableCell>Golden Record</TableCell><TableCell>Payload</TableCell><TableCell>By</TableCell>
            </TableRow></TableHead>
            <TableBody>
              {events.map(ev => (
                <TableRow key={ev.id}>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(ev.created_at)}</TableCell>
                  <TableCell>{SYSTEM_LABEL[ev.target_system] ?? ev.target_system}</TableCell>
                  <TableCell>{EVENT_LABEL[ev.event_type] ?? ev.event_type}</TableCell>
                  <TableCell>{ev.golden_id}<br /><Typography variant="caption" color="text.secondary">{ev.customer_name}</Typography></TableCell>
                  <TableCell><Typography variant="caption" sx={{ fontFamily: 'monospace' }}>{JSON.stringify(ev.payload)}</Typography></TableCell>
                  <TableCell><Typography variant="caption">{ev.created_by}</Typography></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></Box>
        </CardContent></Card>
      )}

      <Dialog open={!!rejecting} onClose={() => setRejecting(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Reject {rejecting?.field_label} change</DialogTitle>
        <DialogContent>
          <Typography variant="body2" sx={{ mb: 2 }}>
            {rejecting?.customer_name}: “{rejecting?.new_value}” will be refused and {SYSTEM_LABEL[rejecting?.source_system ?? ''] ?? 'Salesforce'} asked to restore “{rejecting?.old_value}”.
          </Typography>
          <TextField autoFocus fullWidth multiline minRows={2} label="Reason" value={comment} onChange={e => setComment(e.target.value)} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRejecting(null)}>Cancel</Button>
          <Button color="error" variant="contained" disabled={busy || !comment.trim()} onClick={() => rejecting && decide(rejecting, 'REJECT', comment)}>Reject</Button>
        </DialogActions>
      </Dialog>

      <Snackbar open={!!snack} autoHideDuration={5000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.msg}</Alert> : undefined}
      </Snackbar>
    </Box>
  );
}
