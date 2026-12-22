import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box, Typography, Card, CardContent, Chip, Button, TextField, MenuItem, Grid2 as Grid, Alert, Snackbar,
  Table, TableHead, TableRow, TableCell, TableBody, Stepper, Step, StepLabel, alpha, useTheme, CircularProgress, Tabs, Tab,
} from '@mui/material';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import LinkIcon from '@mui/icons-material/Link';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import {
  axwayApi, RULE_LABEL, SYSTEM_LABEL, fmtDate,
  type IntakePayload, type IntakeRequest, type IntakeSample, type RegionCoverage, type RuleEvaluation,
} from '../api/axway';
import { useUser } from '../context/UserContext';
import { useBrand } from '../config/BrandContext';
import PageHeader from '../components/common/PageHeader';
import PageIcon from '@mui/icons-material/MoveToInbox';

const STATUS_META: Record<IntakeRequest['status'], { label: string; color: string }> = {
  AUTO_LINKED: { label: 'Linked automatically (100%)', color: '#2E7D32' },
  PENDING_FINANCE: { label: 'Waiting for Finance', color: '#ED6C02' },
  LINKED: { label: 'Linked by Finance', color: '#1565C0' },
  CREATED: { label: 'New Golden Record', color: '#6A1B9A' },
};

const EVAL_COLOR: Record<RuleEvaluation['status'], string> = { MATCH: '#2E7D32', NO_MATCH: '#C62828', MISSING: '#9E9E9E' };

const EMPTY: IntakePayload = {
  source_system: 'SFDC_AXWAY', source_id: '', legal_name: '', duns_number: '', tax_id: '', siren: '',
  city: '', postal_code: '', country_code: 'FRA', segment: 'BANKING', customer_type: 'ENTERPRISE', company_size: '',
};

const COUNTRIES = ['FRA', 'DEU', 'GBR', 'NLD', 'BEL', 'ITA', 'ESP', 'CHE', 'IRL', 'SWE', 'ARE', 'USA', 'CAN', 'BRA', 'MEX', 'JPN', 'SGP', 'AUS', 'IND', 'KOR'];

function CascadeTrace({ request }: { request: IntakeRequest }) {
  const evals = request.match_detail?.evaluations ?? [];
  const steps: RuleEvaluation['rule'][] = ['DUNS', 'VAT', 'REG_NO', 'NAME'];
  return (
    <Stepper alternativeLabel nonLinear activeStep={-1} sx={{ my: 1 }}>
      {steps.map(rule => {
        const ev = evals.find(e => e.rule === rule);
        const status = ev?.status;
        const color = status ? EVAL_COLOR[status] : '#BDBDBD';
        const conf = { DUNS: 100, VAT: 80, REG_NO: 80, NAME: 20 }[rule];
        return (
          <Step key={rule} completed={status === 'MATCH'}>
            <StepLabel
              StepIconProps={{ sx: { color: `${color} !important` } }}
              optional={
                <Typography variant="caption" sx={{ color }}>
                  {!ev ? 'not evaluated' : status === 'MATCH' ? `match ${conf}%` : status === 'MISSING' ? 'missing → next' : rule === 'NAME' ? `similarity ${ev.similarity}` : 'differs → next'}
                </Typography>
              }
            >
              {RULE_LABEL[rule]}
            </StepLabel>
          </Step>
        );
      })}
    </Stepper>
  );
}

export default function Intake() {
  const theme = useTheme();
  const brand = useBrand();
  const { currentUser } = useUser();
  const approvalRole = brand.users.find(u => u.email === currentUser?.email)?.approval_role ?? null;
  const isFinance = approvalRole === 'FINANCE' || approvalRole === 'ALL';

  const [tab, setTab] = useState(0);
  const [samples, setSamples] = useState<IntakeSample[]>([]);
  const [requests, setRequests] = useState<IntakeRequest[]>([]);
  const [regions, setRegions] = useState<RegionCoverage[]>([]);
  const [form, setForm] = useState<IntakePayload>(EMPTY);
  const [last, setLast] = useState<IntakeRequest | null>(null);
  const [busy, setBusy] = useState(false);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'warning' | 'error' | 'info' } | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, r, g] = await Promise.all([axwayApi.samples(), axwayApi.intakes(), axwayApi.regions()]);
      setSamples(s); setRequests(r); setRegions(g);
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const pending = useMemo(() => requests.filter(r => r.status === 'PENDING_FINANCE'), [requests]);

  const applySample = (s: IntakeSample) => {
    // A fresh Salesforce ID each time so the same scenario can be replayed
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    setForm({ ...EMPTY, ...s, source_id: `${s.source_id.slice(0, 11)}${suffix}` });
    setLast(null);
  };

  const submit = async () => {
    setBusy(true);
    try {
      const clean = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v === '' ? null : v])) as unknown as IntakePayload;
      const r = await axwayApi.submitIntake(clean);
      setLast(r);
      const meta = STATUS_META[r.status];
      setSnack({ msg: `${r.payload.legal_name}: ${meta.label}${r.golden_id ? ` — ${r.golden_id}` : ''}`, severity: r.status === 'PENDING_FINANCE' ? 'warning' : 'success' });
      await load();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setBusy(false); }
  };

  const decide = async (r: IntakeRequest, decision: 'LINK' | 'CREATE') => {
    setBusy(true);
    try {
      const out = await axwayApi.decide(r.id, decision);
      setSnack({ msg: decision === 'LINK' ? `Linked to ${out.golden_id} — Golden ID returned to ${SYSTEM_LABEL[r.source_system]}` : `New Golden Record ${out.golden_id} — sent to ${SYSTEM_LABEL[r.source_system]} and Workday`, severity: 'success' });
      if (last?.id === r.id) setLast(out as IntakeRequest);
      await load();
    } catch (e) { setSnack({ msg: (e as Error).message, severity: 'error' }); }
    finally { setBusy(false); }
  };

  const resultPanel = (r: IntakeRequest | null, emptyText: string) => !r ? (
    <Typography variant="body2" color="text.secondary">{emptyText}</Typography>
  ) : (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700, mr: 1 }}>{r.payload.legal_name}</Typography>
        <Chip label={STATUS_META[r.status].label} sx={{ bgcolor: alpha(STATUS_META[r.status].color, 0.12), color: STATUS_META[r.status].color, fontWeight: 600 }} />
        <Chip label={`${RULE_LABEL[r.matched_rule]} · ${Number(r.match_confidence)}%`} variant="outlined" />
        {r.golden_id && <Chip label={r.golden_id} color="primary" />}
      </Box>
      <CascadeTrace request={r} />
      {r.candidate_name && (
        <Alert severity={r.status === 'PENDING_FINANCE' ? 'warning' : 'info'} sx={{ mt: 1 }}>
          Proposed Golden Record: <b>{r.candidate_golden_id}</b> — {r.candidate_name}
        </Alert>
      )}
      {r.status === 'PENDING_FINANCE' && (
        <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
          <Button variant="contained" startIcon={<LinkIcon />} disabled={!isFinance || busy} onClick={() => decide(r, 'LINK')}>Same company — link</Button>
          <Button variant="outlined" startIcon={<AddCircleOutlineIcon />} disabled={!isFinance || busy} onClick={() => decide(r, 'CREATE')}>Different company — create</Button>
        </Box>
      )}
      {r.status === 'PENDING_FINANCE' && !isFinance && (
        <Typography variant="caption" color="text.secondary">Switch to a Finance user to decide.</Typography>
      )}
    </Box>
  );

  const requestTable = (rows: IntakeRequest[], emptyText: string) => (
    <Box sx={{ overflowX: 'auto' }}><Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Received</TableCell><TableCell>Source</TableCell><TableCell>Incoming account</TableCell>
          <TableCell>Rule</TableCell><TableCell>Proposed Golden Record</TableCell><TableCell>Status</TableCell><TableCell align="right">Decision</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {rows.length === 0 && (
          <TableRow><TableCell colSpan={7}><Typography variant="body2" color="text.secondary">{emptyText}</Typography></TableCell></TableRow>
        )}
        {rows.map(r => (
          <TableRow key={r.id} hover selected={last?.id === r.id} onClick={() => setLast(r)} sx={{ cursor: 'pointer' }}>
            <TableCell sx={{ whiteSpace: 'nowrap' }}>{fmtDate(r.created_at)}</TableCell>
            <TableCell>{SYSTEM_LABEL[r.source_system] ?? r.source_system}</TableCell>
            <TableCell><b>{r.payload.legal_name}</b><br /><Typography variant="caption" color="text.secondary">{r.source_id} · {r.payload.country_code}</Typography></TableCell>
            <TableCell>{RULE_LABEL[r.matched_rule]} {Number(r.match_confidence)}%</TableCell>
            <TableCell>{r.candidate_golden_id ? `${r.candidate_golden_id} — ${r.candidate_name}` : '—'}</TableCell>
            <TableCell><Chip size="small" label={STATUS_META[r.status].label} sx={{ bgcolor: alpha(STATUS_META[r.status].color, 0.12), color: STATUS_META[r.status].color }} /></TableCell>
            <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
              {r.status === 'PENDING_FINANCE' ? (
                <>
                  <Button size="small" disabled={!isFinance || busy} onClick={(e) => { e.stopPropagation(); decide(r, 'LINK'); }}>Link</Button>
                  <Button size="small" disabled={!isFinance || busy} onClick={(e) => { e.stopPropagation(); decide(r, 'CREATE'); }}>Create</Button>
                </>
              ) : (
                <Typography variant="caption" color="text.secondary">{r.golden_id} · {r.decided_by}</Typography>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table></Box>
  );

  const f = (k: keyof IntakePayload) => ({
    value: (form[k] as string) ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm(prev => ({ ...prev, [k]: e.target.value })),
  });

  return (
    <Box>
      <PageHeader eyebrow="Governance" title="Account Intake" icon={<PageIcon />} subtitle={<>An account created in Salesforce (Axway or SBS) is checked against the Golden Records in cascade:
        DUNS 100% → VAT 80% → Registration No. 80% → Account Name 20%. 100% returns the existing Golden ID; below 100% Finance decides; no match creates a new Golden Record for Salesforce and Workday.</>} />

      <Grid container spacing={2} sx={{ mb: 2 }}>
        {regions.map(r => (
          <Grid key={r.region} size={{ xs: 12, md: 4 }}>
            <Card variant="outlined"><CardContent sx={{ py: 1.5 }}>
              <Typography variant="overline" color="text.secondary">{r.region}</Typography>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>{r.golden_records} Golden Records</Typography>
              <Typography variant="caption" color="text.secondary">{r.source_records} source records · DUNS {r.duns_pct}% · VAT {r.vat_pct}%</Typography>
            </CardContent></Card>
          </Grid>
        ))}
      </Grid>

      <Tabs value={tab} onChange={(_, v) => { setTab(v); setLast(null); }} sx={{ mb: 2 }}>
        <Tab label={`Finance queue${pending.length ? ` (${pending.length})` : ''}`} />
        <Tab label="Simulate a Salesforce creation" />
        <Tab label={`History (${requests.length})`} />
      </Tabs>

      {tab === 0 && (
        <Box>
          <Card variant="outlined"><CardContent>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>Accounts waiting for a Finance decision</Typography>
            {requestTable(pending, 'Nothing to decide — every incoming account was matched or created automatically.')}
          </CardContent></Card>
          {last && (
            <Card variant="outlined" sx={{ mt: 2 }}><CardContent>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>Cascade detail</Typography>
              {resultPanel(last, '')}
            </CardContent></Card>
          )}
        </Box>
      )}

      {tab === 1 && (
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, md: 5 }}>
            <Card variant="outlined">
              <CardContent>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>Simulate a Salesforce account creation</Typography>
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mb: 2 }}>
                {samples.map(s => (
                  <Chip key={s.key} label={s.label} size="small" onClick={() => applySample(s)} variant="outlined" sx={{ fontSize: '0.7rem' }} />
                ))}
              </Box>
              <Grid container spacing={1.5}>
                <Grid size={6}>
                  <TextField select fullWidth size="small" label="Source" value={form.source_system}
                    onChange={e => setForm(p => ({ ...p, source_system: e.target.value as IntakePayload['source_system'] }))}>
                    <MenuItem value="SFDC_AXWAY">Salesforce Axway</MenuItem>
                    <MenuItem value="SFDC_SBS">Salesforce SBS</MenuItem>
                  </TextField>
                </Grid>
                <Grid size={6}><TextField fullWidth size="small" label="Salesforce ID" {...f('source_id')} /></Grid>
                <Grid size={12}><TextField fullWidth size="small" label="Account Name" {...f('legal_name')} /></Grid>
                <Grid size={6}><TextField fullWidth size="small" label="DUNS" {...f('duns_number')} /></Grid>
                <Grid size={6}><TextField fullWidth size="small" label="VAT number" {...f('tax_id')} /></Grid>
                <Grid size={6}><TextField fullWidth size="small" label="Registration No." {...f('siren')} /></Grid>
                <Grid size={6}><TextField fullWidth size="small" label="City" {...f('city')} /></Grid>
                <Grid size={6}>
                  <TextField select fullWidth size="small" label="Country" value={form.country_code} onChange={e => setForm(p => ({ ...p, country_code: e.target.value }))}>
                    {COUNTRIES.map(c => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                  </TextField>
                </Grid>
                <Grid size={6}><TextField fullWidth size="small" label="Company Size" {...f('company_size')} /></Grid>
              </Grid>
              <Button fullWidth variant="contained" startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <CloudUploadIcon />}
                sx={{ mt: 2 }} disabled={busy || !form.legal_name || !form.source_id} onClick={submit}>
                Send to MDM
              </Button>
              </CardContent>
            </Card>
          </Grid>
          <Grid size={{ xs: 12, md: 7 }}>
            <Card variant="outlined" sx={{ height: '100%' }}><CardContent>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>Cascade result</Typography>
              {resultPanel(last, 'Pick a scenario or fill the form, then send it.')}
            </CardContent></Card>
          </Grid>
        </Grid>
      )}

      {tab === 2 && (
        <Box>
          <Card variant="outlined"><CardContent>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>All incoming accounts</Typography>
            {requestTable(requests, 'No account received yet.')}
          </CardContent></Card>
          {last && (
            <Card variant="outlined" sx={{ mt: 2 }}><CardContent>
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1 }}>Cascade detail</Typography>
              {resultPanel(last, '')}
            </CardContent></Card>
          )}
        </Box>
      )}

      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5, color: theme.palette.text.secondary }}>
        Demo scope: Salesforce and Workday calls are simulated and logged in “Change Approvals → Sync log”. The Account Name similarity threshold (0.6) is a demo setting, not a validated business rule.
      </Typography>

      <Snackbar open={!!snack} autoHideDuration={5000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
        {snack ? <Alert severity={snack.severity} onClose={() => setSnack(null)}>{snack.msg}</Alert> : undefined}
      </Snackbar>
    </Box>
  );
}
