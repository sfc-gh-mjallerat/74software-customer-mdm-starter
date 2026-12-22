import { useEffect, useState, useCallback } from 'react';
import {
  Box, Typography, Card, CardContent, Button, Chip, CircularProgress, Alert, Tooltip, Link, Stack, alpha, useTheme,
} from '@mui/material';
import VerifiedIcon from '@mui/icons-material/Verified';
import SendIcon from '@mui/icons-material/Send';
import { delphaApi, DELPHA_CHECKS, type DelphaCheck, type DelphaCheckType } from '../api/delpha';

// Delpha proposes, the field-owning team decides: findings are shown with their evidence and can
// only be raised as change requests (Finance / Sales approval), never applied to the record directly.

function scoreLine(r: Record<string, unknown> | null): string | null {
  if (!r) return null;
  if (typeof r.confidence === 'number') return `confidence ${Math.round(r.confidence * (r.confidence <= 1 ? 100 : 1))}%`;
  // Search mode: input scores rate the (empty) input, the match score rates what was found
  const top = (r.recommendations as Array<{ score?: number }> | undefined)?.[0];
  if (!r.normalized_value && typeof top?.score === 'number') return `match ${Math.round(top.score * 100)}%`;
  const s = r.scores as Record<string, number> | undefined;
  if (!s) return null;
  return Object.entries(s).map(([k, v]) => `${k} ${v}`).join(' · ');
}

function Finding({ check }: { check: DelphaCheck }) {
  const r = check.result;
  if (!r) return null;
  if (check.check_type === 'ULTIMATE_PARENT') {
    const p = r.ultimate_parent as Record<string, string | null> | undefined;
    const fin = r.ultimate_financial_parent as Record<string, string | null> | undefined;
    const evidence = r.evidence_summary as string | null | undefined;
    const source = r.source_url as string | null | undefined;
    return (
      <Box>
        <Typography variant="body2">
          {r.is_self_ultimate ? 'This company is its own ultimate parent.' : <>Parent: <b>{p?.legal_name || p?.commercial_name || '—'}</b>{p?.country ? ` (${p.country})` : ''}</>}
        </Typography>
        {fin && <Typography variant="caption" color="text.secondary" display="block">Financial owner: {fin.legal_name || fin.commercial_name}</Typography>}
        {evidence && <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>{evidence}</Typography>}
        {source && /^https?:\/\//.test(source) && <Link href={source} target="_blank" rel="noopener noreferrer" variant="caption">Source</Link>}
      </Box>
    );
  }
  const top = (r.recommendations as Array<{ url?: string; score?: number }> | undefined)?.[0];
  const value = (r.normalized_value as string) || top?.url;
  return (
    <Typography variant="body2">
      {value ? <b>{value}</b> : 'No value found'}
      {!r.normalized_value && top?.score != null ? ` · found by search, match ${Math.round(top.score * 100)}%` : ''}
      {r.label ? <Chip label={String(r.label)} size="small" variant="outlined" sx={{ ml: 1, height: 20 }} /> : null}
    </Typography>
  );
}

export default function DelphaPanel({ goldenId }: { goldenId: string }) {
  const theme = useTheme();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [checks, setChecks] = useState<DelphaCheck[]>([]);
  const [busy, setBusy] = useState<DelphaCheckType | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setChecks(await delphaApi.checks(goldenId)); } catch (e) { setError((e as Error).message); }
  }, [goldenId]);

  useEffect(() => {
    delphaApi.status().then(s => setConfigured(s.configured)).catch(() => setConfigured(false));
    load();
  }, [load]);

  // Refresh while a job is running (results can take minutes for the ultimate parent)
  const running = checks.some(c => c.status === 'RUNNING');
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [running, load]);

  async function run(type: DelphaCheckType) {
    setBusy(type); setError(null); setNotice(null);
    try {
      const c = await delphaApi.run(goldenId, type);
      if (c.cached) setNotice('Reused the previous Delpha result for this input — no new credits spent.');
      await load();
    } catch (e) { setError((e as Error).message); }
    setBusy(null);
  }

  async function propose(check: DelphaCheck, field: string) {
    setError(null); setNotice(null);
    try {
      const cr = await delphaApi.propose(check.id, field);
      setNotice(`Change request #${cr.id} raised — waiting for ${cr.approver_role === 'FINANCE' ? 'Finance' : 'Sales'} approval.`);
      await load();
    } catch (e) { setError((e as Error).message); }
  }

  const byType = new Map(checks.map(c => [c.check_type, c]));

  return (
    <Box sx={{ mb: 3 }}>
      <Typography variant="subtitle1" fontWeight={700} gutterBottom>
        <VerifiedIcon fontSize="small" sx={{ verticalAlign: 'middle', mr: 0.5 }} />
        Delpha data quality
        <Typography component="span" variant="caption" color="text.secondary" sx={{ ml: 1 }}>
          via MCP · Delpha proposes, the field owner approves
        </Typography>
      </Typography>
      {configured === false && <Alert severity="info" sx={{ mb: 1 }}>Delpha is not configured for this environment (DELPHA_API_KEY).</Alert>}
      {error && <Alert severity="error" sx={{ mb: 1 }} onClose={() => setError(null)}>{error}</Alert>}
      {notice && <Alert severity="success" sx={{ mb: 1 }} onClose={() => setNotice(null)}>{notice}</Alert>}
      <Box display="grid" gridTemplateColumns={{ xs: '1fr', md: '1fr 1fr' }} gap={1.5}>
        {DELPHA_CHECKS.map(def => {
          const c = byType.get(def.type);
          return (
            <Card key={def.type} variant="outlined" sx={{ bgcolor: c?.status === 'DONE' ? alpha(theme.palette.info.main, 0.04) : undefined }}>
              <CardContent sx={{ pb: '12px !important' }}>
                <Box display="flex" alignItems="center" gap={1} mb={1}>
                  <Typography variant="body2" fontWeight={700}>{def.label}</Typography>
                  {c?.status === 'RUNNING' && <Chip size="small" label="Running" icon={<CircularProgress size={12} />} />}
                  {c?.status === 'ERROR' && <Chip size="small" color="error" label="Failed" />}
                  {c?.status === 'DONE' && <Chip size="small" color="info" variant="outlined" label={scoreLine(c.result) ?? 'Done'} />}
                  <Box flex={1} />
                  <Tooltip title={c?.status === 'DONE' ? 'Re-running the same input reuses the stored result' : 'Starts a live Delpha job (uses credits)'}>
                    <span>
                      <Button size="small" variant="outlined" disabled={!configured || busy !== null || c?.status === 'RUNNING'}
                        onClick={() => run(def.type)}>
                        {busy === def.type ? <CircularProgress size={16} /> : c ? 'Check again' : 'Check'}
                      </Button>
                    </span>
                  </Tooltip>
                </Box>
                {!c && <Typography variant="caption" color="text.secondary">{def.hint}</Typography>}
                {c?.status === 'ERROR' && <Typography variant="caption" color="error">{c.error}</Typography>}
                {c?.status === 'DONE' && <Finding check={c} />}
                {c?.status === 'DONE' && c.proposals.length > 0 && (
                  <Stack spacing={0.5} mt={1}>
                    {c.proposals.map(p => (
                      <Box key={p.field_name} display="flex" alignItems="center" gap={1}>
                        <Typography variant="caption" sx={{ flex: 1 }}>
                          {p.field_label}: <s>{p.current_value ?? '—'}</s> → <b>{p.new_value}</b>
                        </Typography>
                        <Button size="small" startIcon={<SendIcon fontSize="small" />} onClick={() => propose(c, p.field_name)}>Propose</Button>
                      </Box>
                    ))}
                  </Stack>
                )}
                {c?.status === 'DONE' && c.proposals.length === 0 && (
                  <Typography variant="caption" color="text.secondary" display="block" mt={0.5}>Nothing to change: the Golden Record already holds this value.</Typography>
                )}
              </CardContent>
            </Card>
          );
        })}
      </Box>
    </Box>
  );
}
