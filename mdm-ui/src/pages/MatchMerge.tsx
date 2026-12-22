import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box, Typography, Card, CardContent, Chip, alpha, Button, Grid2 as Grid, useTheme,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField, CircularProgress,
  Tabs, Tab, InputAdornment, Tooltip, IconButton, LinearProgress,
  Table, TableHead, TableBody, TableRow, TableCell,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import SearchIcon from '@mui/icons-material/Search';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import LockIcon from '@mui/icons-material/Lock';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import UndoIcon from '@mui/icons-material/Undo';
import HubIcon from '@mui/icons-material/Hub';
import { AnimatePresence, m } from 'motion/react';
import StageChip from '../components/StageChip';
import DqScoreBar from '../components/DqScoreBar';
import TabCount from '../components/common/TabCount';
import PageHeader from '../components/common/PageHeader';
import PageIcon from '@mui/icons-material/MergeType';
import { useToast } from '../components/common/Toast';
import { matchApi, customersApi, productsApi, locksApi, type MergePreview, type MergeHistoryEntry, type SurvivorshipRule } from '../api/client';
import type { MatchCandidate, Customer, Product } from '../types/models';
import { useUser } from '../context/UserContext';

const METHOD_COLORS: Record<string, string> = {
  FUZZY: '#66BB6A', COMPOSITE: '#FF9800', EMBEDDING: '#2196F3', LLM_JUDGE: '#AB47BC',
};
// One business colour scale for match confidence: green = auto-link, amber = Finance decides, red = weak
const SCORE_HIGH = '#66BB6A', SCORE_MID = '#FFA726', SCORE_LOW = '#EF5350', NEUTRAL = '#78909C';
function scoreColor(score: number): string {
  if (score >= 100) return SCORE_HIGH;
  if (score >= 80) return SCORE_MID;
  return SCORE_LOW;
}
const CASCADE_SCORES: Record<string, number> = { CASCADE_DUNS: 100, CASCADE_VAT: 80, CASCADE_REG_NO: 80, CASCADE_NAME: 20 };
const CASCADE_LABELS: Record<string, string> = {
  CASCADE_DUNS: 'DUNS · 100%', CASCADE_VAT: 'VAT · 80%', CASCADE_REG_NO: 'Registration No. · 80%', CASCADE_NAME: 'Account Name · 20%',
};
const CASCADE_WHY: Record<string, string> = {
  CASCADE_DUNS: 'Same DUNS number: the same legal entity, linked to the Golden ID automatically.',
  CASCADE_VAT: 'Same VAT number but no shared DUNS: Finance confirms before linking.',
  CASCADE_REG_NO: 'Same company registration number but no shared DUNS or VAT: Finance confirms.',
  CASCADE_NAME: 'Only the account name is close: a weak signal, review carefully.',
};
function methodColor(method: string): string {
  if (method.endsWith('+LLM')) return '#AB47BC';
  if (CASCADE_SCORES[method] != null) return scoreColor(CASCADE_SCORES[method]);
  return METHOD_COLORS[method] || NEUTRAL;
}
function methodLabel(method: string): string {
  if (CASCADE_LABELS[method.replace('+LLM', '')] && !method.endsWith('+LLM')) return CASCADE_LABELS[method];
  if (method.endsWith('+LLM')) {
    const base = method.replace('+LLM', '');
    return `${base.charAt(0) + base.slice(1).toLowerCase()} → LLM`;
  }
  return method;
}

const FIELD_LABELS: Record<string, string> = {
  legal_name: 'Legal name', trade_name: 'Trade name', tax_id: 'VAT number', duns_number: 'DUNS', siren: 'Registration No.',
  siret: 'SIRET', address_line1: 'Address', city: 'City', postal_code: 'Postal code', country_code: 'Country', phone: 'Phone',
  email: 'E-mail', website: 'Website', customer_type: 'Type', segment: 'Segment', industry_code: 'Industry', lifecycle_stage: 'Stage',
  name: 'Name', sku: 'SKU', ean: 'EAN', short_desc: 'Description', brand: 'Brand', manufacturer: 'Manufacturer', list_price: 'List price',
  currency_code: 'Currency', product_type: 'Type', esg_rating: 'ESG rating', weight_kg: 'Weight (kg)', source_system: 'Source',
};
const label = (f: string) => FIELD_LABELS[f] || f.replace(/_/g, ' ');

const RULES: Record<SurvivorshipRule, { text: string; color: string }> = {
  manual:   { text: 'manual pick',      color: '#FFA726' },
  locked:   { text: 'locked',           color: '#29B6F6' },
  survivor: { text: 'survivor record',  color: '#66BB6A' },
  filled:   { text: 'filled (survivor empty)', color: '#26A69A' },
  empty:    { text: '',                 color: NEUTRAL },
};

/** "Why this match": every compared field as a bar, plus the cascade rule that decided the score. */
function ScoreExplanation({ match }: { match: MatchCandidate }) {
  const theme = useTheme();
  const fields = Object.entries(match.match_fields || {}).filter(([f]) => !f.startsWith('llm_') && !f.startsWith('original_'));
  const base = match.match_method.replace('+LLM', '');
  return (
    <Box sx={{ width: '100%' }}>
      <Typography variant="overline" sx={{ color: theme.palette.text.secondary, display: 'block', textAlign: 'center' }}>Why this match</Typography>
      {fields.map(([f, s]) => {
        const n = typeof s === 'number' ? s : parseFloat(String(s));
        const isNum = !isNaN(n);
        const pct = isNum ? Math.max(0, Math.min(1, n)) * 100 : String(s).toUpperCase() === 'MATCH' ? 100 : 0;
        const c = pct >= 99.9 ? SCORE_HIGH : pct >= 80 ? SCORE_MID : SCORE_LOW;
        return (
          <Box key={f} sx={{ mb: 0.75 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Typography variant="caption" sx={{ fontSize: '0.68rem' }}>{label(f)}</Typography>
              <Typography variant="caption" sx={{ fontSize: '0.68rem', color: c, fontWeight: 600 }}>{isNum ? `${pct.toFixed(0)}%` : String(s)}</Typography>
            </Box>
            <LinearProgress variant="determinate" value={pct} sx={{ height: 4, borderRadius: '10px', bgcolor: alpha(c, 0.12), '& .MuiLinearProgress-bar': { bgcolor: c } }} />
          </Box>
        );
      })}
      {CASCADE_WHY[base] && (
        <Typography variant="caption" sx={{ display: 'block', mt: 1, fontSize: '0.68rem', color: theme.palette.text.secondary, textAlign: 'center' }}>{CASCADE_WHY[base]}</Typography>
      )}
      {match.match_fields?.llm_reasoning != null ? (
        <Box sx={{ mt: 1, p: 1, bgcolor: alpha('#AB47BC', 0.06), borderRadius: 1, border: `1px solid ${alpha('#AB47BC', 0.2)}` }}>
          <Typography variant="caption" sx={{ color: '#AB47BC', fontWeight: 600, display: 'block', mb: 0.3 }}>AI Reasoning</Typography>
          {match.match_fields.original_method != null && <Typography variant="caption" sx={{ color: '#FF9800', fontSize: '0.65rem', display: 'block', mb: 0.3 }}>Originally detected by {String(match.match_fields.original_method)} at {String(match.match_fields.original_score)}%</Typography>}
          <Typography variant="caption" sx={{ color: theme.palette.text.secondary, fontSize: '0.7rem' }}>{String(match.match_fields.llm_reasoning)}</Typography>
        </Box>
      ) : null}
    </Box>
  );
}

function EntityCard({ entityType, entity }: { entityType: string; entity: Customer | Product | null }) {
  const theme = useTheme();
  if (!entity) return <Typography variant="body2">Unknown entity</Typography>;
  const isCustomer = entityType === 'CUSTOMER';
  const name = isCustomer ? (entity as Customer).legal_name : (entity as Product).name;
  const rows = isCustomer
    ? [['VAT', (entity as Customer).tax_id], ['DUNS', (entity as Customer).duns_number], ['City', (entity as Customer).city], ['Country', (entity as Customer).country_code], ['Segment', (entity as Customer).segment]]
    : [['SKU', (entity as Product).sku], ['EAN', (entity as Product).ean], ['Brand', (entity as Product).brand], ['Price', (entity as Product).list_price ? `€${Number((entity as Product).list_price).toFixed(2)}` : null]];
  return (
    <Card sx={{ bgcolor: alpha(theme.palette.text.primary, 0.02), '&:hover': { transform: 'none' } }}>
      <CardContent>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}><StageChip stage={entity.lifecycle_stage} /><Chip label={entity.source_system} size="small" variant="outlined" sx={{ fontSize: '0.65rem' }} /></Box>
        <Typography variant="body1" sx={{ fontWeight: 600, mb: 1 }}>{name}</Typography>
        {rows.map(([l, v]) => (
          <Box key={l as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.3 }}><Typography variant="caption" sx={{ color: theme.palette.text.secondary }}>{l}</Typography><Typography variant="caption">{(v as string) ?? '-'}</Typography></Box>
        ))}
        <Box sx={{ mt: 1 }}><DqScoreBar value={entity.dq_score != null ? parseFloat(String(entity.dq_score)) : null} label="DQ" /></Box>
      </CardContent>
    </Card>
  );
}

/** Pairs that share a record form one cluster (e.g. one Axway account and two SBS copies). */
function clusterPairs(pairs: MatchCandidate[]): MatchCandidate[][] {
  const parent = new Map<string, string>();
  const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  for (const p of pairs) { const a = find(p.entity_id_a), b = find(p.entity_id_b); if (a !== b) parent.set(a, b); }
  const groups = new Map<string, MatchCandidate[]>();
  for (const p of pairs) { const k = find(p.entity_id_a); groups.set(k, [...(groups.get(k) || []), p]); }
  return [...groups.values()].sort((x, y) => Math.max(...y.map(p => Number(p.match_score))) - Math.max(...x.map(p => Number(p.match_score))));
}

const HISTORY_TAB = 2;

export default function MatchMerge() {
  const theme = useTheme();
  const toast = useToast();
  const { canEdit } = useUser();
  const [matches, setMatches] = useState<MatchCandidate[]>([]);
  const [entities, setEntities] = useState<Record<string, Customer | Product>>({});
  const [history, setHistory] = useState<MergeHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [rejectDialog, setRejectDialog] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [mergeDialog, setMergeDialog] = useState<MatchCandidate | null>(null);
  const [mergeSurvivor, setMergeSurvivor] = useState<'A' | 'B'>('A');
  const [fieldPicks, setFieldPicks] = useState<Record<string, 'A' | 'B'>>({});
  const [preview, setPreview] = useState<MergePreview | null>(null);
  const [lockVersion, setLockVersion] = useState(0);
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichingId, setEnrichingId] = useState<number | null>(null);
  const [unmergingId, setUnmergingId] = useState<number | null>(null);
  const [hasScanned, setHasScanned] = useState(false);
  const [tab, setTab] = useState(0);
  const [searchCustomer, setSearchCustomer] = useState('');
  const [searchProduct, setSearchProduct] = useState('');

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [matchData, custs, prods, hist] = await Promise.all([matchApi.list(), customersApi.list(), productsApi.list(), matchApi.history().catch(() => [])]);
      setMatches(matchData);
      const map: Record<string, Customer | Product> = {};
      custs.forEach(c => { map[c.id] = c; });
      prods.forEach(p => { map[p.id] = p; });
      setEntities(map);
      setHistory(hist);
    } catch (e) { toast(`Failed to load: ${(e as Error).message}`, { severity: 'error' }); }
    finally { setLoading(false); }
  }, [toast]);
  useEffect(() => { fetchData(); }, [fetchData]);

  const pending = matches.filter(m => m.status === 'PENDING').filter(m => entities[m.entity_id_a] || entities[m.entity_id_b]);
  const customerPending = useMemo(() => pending.filter(m => m.entity_type === 'CUSTOMER'), [pending]);
  const productPending = useMemo(() => pending.filter(m => m.entity_type === 'PRODUCT'), [pending]);

  const nameOf = useCallback((id: string, type: string) => {
    const e = entities[id];
    return e ? String(type === 'CUSTOMER' ? (e as Customer).legal_name : (e as Product).name) : '';
  }, [entities]);

  const filterMatches = useCallback((list: MatchCandidate[], search: string) => {
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(m => nameOf(m.entity_id_a, m.entity_type).toLowerCase().includes(q)
      || nameOf(m.entity_id_b, m.entity_type).toLowerCase().includes(q)
      || m.match_method.toLowerCase().includes(q) || String(m.match_score).includes(q));
  }, [nameOf]);

  const filteredCustomers = useMemo(() => filterMatches(customerPending, searchCustomer), [filterMatches, customerPending, searchCustomer]);
  const filteredProducts = useMemo(() => filterMatches(productPending, searchProduct), [filterMatches, productPending, searchProduct]);
  const currentList = tab === 0 ? filteredCustomers : filteredProducts;
  const clusters = useMemo(() => clusterPairs(currentList), [currentList]);
  const currentSearch = tab === 0 ? searchCustomer : searchProduct;
  const setCurrentSearch = tab === 0 ? setSearchCustomer : setSearchProduct;

  // The survivorship preview comes from the same engine that performs the merge
  useEffect(() => {
    if (!mergeDialog) { setPreview(null); return; }
    let alive = true;
    const survivorId = mergeSurvivor === 'A' ? mergeDialog.entity_id_a : mergeDialog.entity_id_b;
    matchApi.preview(mergeDialog.id, { survivor_id: survivorId, field_overrides: fieldPicks })
      .then(p => { if (alive) setPreview(p); })
      .catch(e => toast(`Preview failed: ${(e as Error).message}`, { severity: 'error' }));
    return () => { alive = false; };
  }, [mergeDialog, mergeSurvivor, fieldPicks, lockVersion, toast]);

  const openMergeDialog = async (match: MatchCandidate) => {
    const eA = entities[match.entity_id_a];
    const eB = entities[match.entity_id_b];
    setMergeSurvivor((parseFloat(String(eA?.dq_score)) || 0) >= (parseFloat(String(eB?.dq_score)) || 0) ? 'A' : 'B');
    setFieldPicks({});
    setMergeDialog(match);
  };

  const unmerge = useCallback(async (historyId: number) => {
    setUnmergingId(historyId);
    try {
      await matchApi.unmerge(historyId);
      toast('Merge undone: both records restored and the pair is back in review', { severity: 'info' });
      await fetchData();
    } catch (e) { toast(`Unmerge failed: ${(e as Error).message}`, { severity: 'error' }); }
    finally { setUnmergingId(null); }
  }, [fetchData, toast]);

  const confirmMerge = async () => {
    if (!mergeDialog) return;
    try {
      setSaving(true);
      const survivorId = mergeSurvivor === 'A' ? mergeDialog.entity_id_a : mergeDialog.entity_id_b;
      const result = await matchApi.resolve(mergeDialog.id, 'CONFIRMED', {
        survivor_id: survivorId,
        field_overrides: Object.keys(fieldPicks).length > 0 ? fieldPicks : undefined,
      }) as unknown as { survivor_name?: string; golden_id?: string; fields_enriched?: number; locked_kept?: number; history_id?: number | null };
      setMatches(prev => prev.map(m => m.id === mergeDialog.id ? { ...m, status: 'MERGED' } : m));
      const extra = [result.fields_enriched ? `${result.fields_enriched} field${result.fields_enriched > 1 ? 's' : ''} from the other record` : '', result.locked_kept ? `${result.locked_kept} locked kept` : ''].filter(Boolean).join(', ');
      toast(`Merged into "${result.survivor_name}" · ${result.golden_id}${extra ? ` · ${extra}` : ''}`, {
        severity: 'success',
        action: result.history_id ? { label: 'Undo', onClick: () => unmerge(result.history_id!) } : undefined,
      });
      setMergeDialog(null);
      matchApi.history().then(setHistory).catch(() => {});
    } catch (e) { toast(`Merge failed: ${(e as Error).message}`, { severity: 'error' }); }
    finally { setSaving(false); }
  };

  const confirmReject = async () => {
    if (rejectDialog == null) return;
    try {
      setSaving(true);
      await matchApi.resolve(rejectDialog, 'REJECTED');
      setMatches(prev => prev.map(m => m.id === rejectDialog ? { ...m, status: 'REJECTED' } : m));
      toast('Marked as false positive: these records stay separate', { severity: 'warning' });
      setRejectDialog(null); setRejectReason('');
    } catch (e) { toast(`Reject failed: ${(e as Error).message}`, { severity: 'error' }); }
    finally { setSaving(false); }
  };

  const toggleLock = async (entityId: string, field: string, locked: boolean) => {
    if (!mergeDialog) return;
    try {
      await locksApi.set(mergeDialog.entity_type, entityId, field, !locked);
      toast(!locked ? `${label(field)} locked: merges will keep this value` : `${label(field)} unlocked`, { severity: 'info' });
      setLockVersion(v => v + 1);
    } catch (e) { toast(`Lock failed: ${(e as Error).message}`, { severity: 'error' }); }
  };

  const renderPair = (match: MatchCandidate) => (
    <m.div key={match.id} layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 40, transition: { duration: 0.2 } }}>
      <Card sx={{ mb: 2, border: `1px solid ${alpha(scoreColor(Number(match.match_score)), 0.25)}`, '&:hover': { transform: 'none' } }}>
        <CardContent>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Chip label={methodLabel(match.match_method)} size="small" sx={{ fontSize: '0.7rem', bgcolor: alpha(methodColor(match.match_method), 0.15), color: methodColor(match.match_method) }} />
              <Typography variant="h6" sx={{ color: scoreColor(Number(match.match_score)) }}>{match.match_score}% match</Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 1 }}>
              {canEdit && !String(match.match_method).includes('LLM') && <Button variant="outlined" size="small" startIcon={enrichingId === match.id ? <CircularProgress size={14} /> : <AutoFixHighIcon />} disabled={enrichingId != null} sx={{ color: '#AB47BC', borderColor: '#AB47BC' }} onClick={async () => {
                setEnrichingId(match.id);
                try {
                  const result = await matchApi.aiDedup(match.id);
                  if (result.status === 'already_enriched') toast('Already enriched by AI', { severity: 'info' });
                  else toast(`AI Dedup: ${result.candidate.match_method} → ${result.candidate.match_score}%`);
                  await fetchData();
                } catch (e) { toast(`AI Dedup failed: ${(e as Error).message}`, { severity: 'error' }); }
                finally { setEnrichingId(null); }
              }}>AI Dedup</Button>}
              {canEdit && <Button variant="contained" color="success" startIcon={<CheckCircleIcon />} size="small" onClick={() => openMergeDialog(match)}>Review & merge</Button>}
              {canEdit && <Button variant="outlined" color="error" startIcon={<CancelIcon />} size="small" onClick={() => { setRejectDialog(match.id); setRejectReason(''); }}>Not a duplicate</Button>}
            </Box>
          </Box>
          <Grid container spacing={2} alignItems="stretch">
            <Grid size={{ xs: 12, md: 4.5 }}><EntityCard entityType={match.entity_type} entity={entities[match.entity_id_a] || null} /></Grid>
            <Grid size={{ xs: 12, md: 3 }} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
              <CompareArrowsIcon sx={{ fontSize: 32, color: alpha(theme.palette.text.primary, 0.2), mb: 0.5 }} />
              <ScoreExplanation match={match} />
            </Grid>
            <Grid size={{ xs: 12, md: 4.5 }}><EntityCard entityType={match.entity_type} entity={entities[match.entity_id_b] || null} /></Grid>
          </Grid>
        </CardContent>
      </Card>
    </m.div>
  );

  return (
    <Box>
      <PageHeader eyebrow="Operations" title="Match & Merge" icon={<PageIcon />} subtitle={<>{pending.length} pending pair{pending.length !== 1 ? 's' : ''} · {history.filter(h => !h.unmerged_at).length} merge{history.length !== 1 ? 's' : ''} in history {loading && <CircularProgress size={14} sx={{ ml: 1 }} />}</>} actions={canEdit && <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant="contained" startIcon={scanning ? <CircularProgress size={16} /> : <SearchIcon />} disabled={scanning || enriching} onClick={async () => {
            setScanning(true);
            toast('Scanning: fuzzy + composite rules...', { severity: 'info' });
            try {
              const result = await matchApi.scan();
              const total = result.results.reduce((s, r) => s + r.stage0_fuzzy + r.stage1_composite, 0);
              await fetchData();
              toast(`Scan complete: ${total} candidate${total !== 1 ? 's' : ''} (${result.results.map(r => `${r.type}: ${r.stage0_fuzzy} fuzzy, ${r.stage1_composite} composite`).join('; ')})`);
            } catch (e) { toast(`Scan failed: ${(e as Error).message}`, { severity: 'error' }); }
            finally { setScanning(false); setHasScanned(true); }
          }}>Scan for Matches</Button>
          <Button variant="outlined" startIcon={enriching ? <CircularProgress size={16} /> : <AutoFixHighIcon />} disabled={scanning || enriching || pending.length === 0} sx={{ color: '#AB47BC', borderColor: '#AB47BC' }} onClick={async () => {
            setEnriching(true);
            toast('AI Dedup: embedding similarity + LLM judge on all candidates...', { severity: 'info' });
            try {
              const result = await matchApi.enrich();
              const total = result.results.reduce((s, r) => s + r.embedding + r.llm, 0);
              await fetchData();
              toast(`AI Dedup complete: ${total} update${total !== 1 ? 's' : ''} (${result.results.map(r => `${r.type}: ${r.embedding} embedding, ${r.llm} LLM`).join('; ')})`);
            } catch (e) { toast(`AI Dedup failed: ${(e as Error).message}`, { severity: 'error' }); }
            finally { setEnriching(false); }
          }}>AI Dedup All</Button>
        </Box>} />

      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)}>
          <Tab label={<TabCount label="Customers" count={customerPending.length} color="warning" />} />
          <Tab label={<TabCount label="Products" count={productPending.length} color="warning" />} />
          <Tab label={<TabCount label="Merge history" count={history.filter(h => !h.unmerged_at).length} />} />
        </Tabs>
      </Box>

      {tab === HISTORY_TAB ? (
        <Card sx={{ '&:hover': { transform: 'none' } }}>
          {history.length === 0 ? (
            <CardContent><Typography sx={{ color: theme.palette.text.secondary, textAlign: 'center', py: 3 }}>No merge yet. Every merge appears here and can be undone.</Typography></CardContent>
          ) : (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>When</TableCell><TableCell>Golden ID</TableCell><TableCell>Survivor</TableCell><TableCell>Merged record</TableCell>
                  <TableCell>Survivorship</TableCell><TableCell>By</TableCell><TableCell align="right" />
                </TableRow>
              </TableHead>
              <TableBody>
                {history.map(h => {
                  const rules = Object.values(h.survivorship || {}).reduce<Record<string, number>>((acc, d) => { if (d.from === 'merged' || d.source !== 'survivor') acc[d.source] = (acc[d.source] || 0) + 1; return acc; }, {});
                  return (
                    <TableRow key={h.id} sx={{ opacity: h.unmerged_at ? 0.5 : 1 }}>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{new Date(h.merged_at).toLocaleString()}</TableCell>
                      <TableCell><Chip size="small" label={h.golden_id || '—'} variant="outlined" sx={{ fontFamily: 'monospace', fontSize: '0.7rem' }} /></TableCell>
                      <TableCell><Typography variant="body2" sx={{ fontWeight: 600 }}>{h.survivor_name}</Typography><Typography variant="caption">{h.survivor_source}</Typography></TableCell>
                      <TableCell><Typography variant="body2" sx={{ textDecoration: h.unmerged_at ? 'none' : 'line-through' }}>{h.merged_name}</Typography><Typography variant="caption">{h.merged_source}</Typography></TableCell>
                      <TableCell>
                        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                          {Object.entries(rules).map(([r, n]) => <Chip key={r} size="small" label={`${n} ${RULES[r as SurvivorshipRule]?.text || r}`} sx={{ fontSize: '0.62rem', height: 18, bgcolor: alpha(RULES[r as SurvivorshipRule]?.color || NEUTRAL, 0.15), color: RULES[r as SurvivorshipRule]?.color || NEUTRAL }} />)}
                          {Object.keys(rules).length === 0 && <Typography variant="caption">survivor kept as-is</Typography>}
                        </Box>
                      </TableCell>
                      <TableCell>{h.merged_by}</TableCell>
                      <TableCell align="right">
                        {h.unmerged_at
                          ? <Typography variant="caption">Undone by {h.unmerged_by}</Typography>
                          : canEdit && (
                            <Tooltip title={h.reversible ? 'Restore both records as they were before the merge' : 'Merged before snapshots were recorded'}>
                              <span>
                                <Button size="small" variant="outlined" startIcon={unmergingId === h.id ? <CircularProgress size={14} /> : <UndoIcon />} disabled={!h.reversible || unmergingId != null} onClick={() => unmerge(h.id)}>Unmerge</Button>
                              </span>
                            </Tooltip>
                          )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      ) : (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 2, mb: 2 }}>
            <TextField
              size="small"
              placeholder={`Search ${tab === 0 ? 'customer' : 'product'} matches...`}
              value={currentSearch}
              onChange={(e) => setCurrentSearch(e.target.value)}
              sx={{ width: 360 }}
              slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
            />
            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap' }}>
              {[[SCORE_HIGH, '100% · auto-link to Golden ID'], [SCORE_MID, '80% · Finance decides'], [SCORE_LOW, '< 80% · weak match']].map(([c, l]) => (
                <Box key={l} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: c }} />
                  <Typography variant="caption" sx={{ color: theme.palette.text.secondary }}>{l}</Typography>
                </Box>
              ))}
            </Box>
          </Box>

          {!loading && !scanning && currentList.length === 0 && (
            <Card sx={{ p: 4, textAlign: 'center' }}>
              <Typography variant="h6" sx={{ color: theme.palette.text.secondary }}>
                {hasScanned || currentSearch
                  ? (currentSearch ? 'No matches found for this search' : `No duplicate ${tab === 0 ? 'customer' : 'product'} candidates`)
                  : 'Click "Scan for Matches" to detect potential duplicates'}
              </Typography>
            </Card>
          )}

          <AnimatePresence mode="popLayout">
            {clusters.map(cluster => {
              if (cluster.length === 1) return renderPair(cluster[0]);
              const ids = new Set(cluster.flatMap(p => [p.entity_id_a, p.entity_id_b]));
              const type = cluster[0].entity_type;
              return (
                <m.div key={`cluster-${cluster.map(p => p.id).join('-')}`} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  <Box sx={{ mb: 3, p: 1.5, borderRadius: '14px', border: `1px dashed ${alpha(theme.palette.primary.main, 0.4)}`, bgcolor: alpha(theme.palette.primary.main, 0.03) }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
                      <HubIcon fontSize="small" color="primary" />
                      <Typography variant="subtitle2">Cluster of {ids.size} records · {cluster.length} pairs</Typography>
                      {[...ids].map(id => <Chip key={id} size="small" variant="outlined" label={`${nameOf(id, type)} · ${entities[id]?.source_system ?? ''}`} sx={{ fontSize: '0.65rem' }} />)}
                    </Box>
                    <AnimatePresence mode="popLayout">{cluster.map(renderPair)}</AnimatePresence>
                  </Box>
                </m.div>
              );
            })}
          </AnimatePresence>
        </>
      )}

      <Dialog open={!!mergeDialog} onClose={() => setMergeDialog(null)} maxWidth="md" fullWidth>
        <DialogTitle>Review merge · survivorship</DialogTitle>
        <DialogContent>
          {mergeDialog && (() => {
            const eA = entities[mergeDialog.entity_id_a];
            const eB = entities[mergeDialog.entity_id_b];
            if (!eA || !eB) return <Typography>Loading entities...</Typography>;
            const isCustomer = mergeDialog.entity_type === 'CUSTOMER';
            const rec = { A: eA as unknown as Record<string, unknown>, B: eB as unknown as Record<string, unknown> };
            const compareFields = (isCustomer
              ? ['legal_name', 'trade_name', 'tax_id', 'duns_number', 'siren', 'siret', 'address_line1', 'city', 'postal_code', 'country_code', 'phone', 'email', 'website', 'customer_type', 'segment', 'industry_code', 'lifecycle_stage']
              : ['name', 'sku', 'ean', 'short_desc', 'brand', 'manufacturer', 'list_price', 'currency_code', 'product_type', 'esg_rating', 'weight_kg', 'lifecycle_stage'])
              .filter(f => !preview || preview.fields[f]);
            const isLocked = (side: 'A' | 'B', f: string) => !!preview?.locks.find(l => l.entity_id === rec[side].id && l.field === f);
            const overrideCount = Object.keys(fieldPicks).length;
            const fromOther = preview ? compareFields.filter(f => preview.fields[f]?.from && preview.fields[f].from !== mergeSurvivor).length : 0;

            const pickCell = (field: string, side: 'A' | 'B') => {
              if (!canEdit || empty(rec[side][field])) return;
              const next = { ...fieldPicks };
              if (fieldPicks[field] === side) delete next[field];
              else if (preview?.fields[field]?.from === side && preview.fields[field].rule !== 'manual') return;
              else next[field] = side;
              setFieldPicks(next);
            };

            const survivorBox = (side: 'A' | 'B') => {
              const e = side === 'A' ? eA : eB;
              const on = mergeSurvivor === side;
              return (
                <Box onClick={() => { setMergeSurvivor(side); setFieldPicks({}); }} sx={{
                  flex: 1, p: 1.5, borderRadius: '10px', cursor: 'pointer', transition: 'all 0.15s',
                  border: `2px solid ${on ? SCORE_HIGH : alpha(theme.palette.divider, 0.3)}`, bgcolor: on ? alpha(SCORE_HIGH, 0.06) : 'transparent',
                }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                    <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center' }}>
                      <Chip label={side} size="small" sx={{ fontWeight: 700, bgcolor: on ? SCORE_HIGH : alpha(theme.palette.text.primary, 0.08), color: on ? '#fff' : 'inherit', minWidth: 28 }} />
                      <Chip label={e.source_system} size="small" variant="outlined" sx={{ fontSize: '0.62rem', height: 18 }} />
                    </Box>
                    {on ? <Chip label="SURVIVOR" size="small" color="success" variant="outlined" sx={{ fontSize: '0.6rem', height: 18 }} />
                      : <Chip label="soft-deleted, reversible" size="small" sx={{ fontSize: '0.6rem', height: 18, opacity: 0.6 }} />}
                  </Box>
                  <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>{String(rec[side][isCustomer ? 'legal_name' : 'name'] ?? '')}</Typography>
                  <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                    <StageChip stage={e.lifecycle_stage} />
                    <Typography variant="caption" color="text.secondary">DQ {parseFloat(String(e.dq_score)) || 0}%{preview?.default_survivor === side ? ' · highest DQ' : ''}</Typography>
                  </Box>
                </Box>
              );
            };

            const valueCell = (field: string, side: 'A' | 'B') => {
              const d = preview?.fields[field];
              const val = rec[side][field];
              const chosen = d?.from === side;
              const identical = String(rec.A[field] ?? '') === String(rec.B[field] ?? '');
              const rule = d ? RULES[d.rule] : null;
              const locked = isLocked(side, field);
              return (
                <TableCell onClick={() => pickCell(field, side)} sx={{
                  cursor: canEdit && !empty(val) ? 'pointer' : 'default', verticalAlign: 'top',
                  bgcolor: chosen && !identical ? alpha(rule?.color || SCORE_HIGH, 0.08) : 'transparent',
                  borderLeft: `3px solid ${chosen && !identical ? rule?.color || SCORE_HIGH : 'transparent'}`,
                  '&:hover .lock-btn': { opacity: 1 },
                }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Typography variant="body2" sx={{ flex: 1, fontWeight: chosen ? 600 : 400, color: chosen || identical ? theme.palette.text.primary : alpha(theme.palette.text.primary, 0.4), fontSize: '0.8rem', wordBreak: 'break-word' }}>
                      {empty(val) ? '—' : String(val)}
                    </Typography>
                    {canEdit && !empty(val) && (
                      <Tooltip title={locked ? 'Validated value: click to unlock' : 'Lock this value: merges will keep it'}>
                        <IconButton size="small" className="lock-btn" sx={{ opacity: locked ? 1 : 0, p: 0.25, color: locked ? RULES.locked.color : theme.palette.text.secondary }}
                          onClick={(ev) => { ev.stopPropagation(); toggleLock(String(rec[side].id), field, locked); }}>
                          {locked ? <LockIcon sx={{ fontSize: 14 }} /> : <LockOpenIcon sx={{ fontSize: 14 }} />}
                        </IconButton>
                      </Tooltip>
                    )}
                  </Box>
                  {chosen && !identical && rule?.text && (
                    <Typography variant="caption" sx={{ color: rule.color, fontSize: '0.64rem', fontWeight: 600 }}>
                      {rule.text}{d?.rule === 'locked' && d.lockedBy ? ` by ${d.lockedBy}` : ''}
                    </Typography>
                  )}
                </TableCell>
              );
            };

            return (
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ mb: 2, display: 'block' }}>
                  Pick the surviving record. Values follow the rules: <b>locked</b> values first, then the <b>survivor record</b>, and empty fields are <b>filled</b> from the other record. Click a value to override it, hover it to lock it.
                </Typography>
                <Box sx={{ display: 'flex', gap: 2, mb: 2, alignItems: 'stretch' }}>
                  {survivorBox('A')}
                  <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <Tooltip title="Swap survivor"><IconButton size="small" onClick={() => { setMergeSurvivor(mergeSurvivor === 'A' ? 'B' : 'A'); setFieldPicks({}); }}><SwapHorizIcon /></IconButton></Tooltip>
                  </Box>
                  {survivorBox('B')}
                </Box>
                <Box sx={{ mb: 1, display: 'flex', alignItems: 'center', gap: 1, minHeight: 28 }}>
                  {!preview && <CircularProgress size={14} />}
                  {preview && <Chip label={`${fromOther} value${fromOther !== 1 ? 's' : ''} taken from the other record`} size="small" variant="outlined" sx={{ fontSize: '0.7rem' }} />}
                  {overrideCount > 0 && <>
                    <Chip label={`${overrideCount} manual pick${overrideCount > 1 ? 's' : ''}`} size="small" sx={{ fontSize: '0.7rem', bgcolor: alpha(RULES.manual.color, 0.15), color: RULES.manual.color }} />
                    <Button size="small" variant="text" sx={{ fontSize: '0.7rem' }} onClick={() => setFieldPicks({})}>Reset picks</Button>
                  </>}
                </Box>
                <Box sx={{ maxHeight: 400, overflow: 'auto', border: `1px solid ${theme.palette.divider}`, borderRadius: '10px' }}>
                  <Table size="small" stickyHeader>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ width: '20%' }}>Field</TableCell>
                        <TableCell sx={{ width: '40%' }}>Record A · {eA.source_system}</TableCell>
                        <TableCell sx={{ width: '40%' }}>Record B · {eB.source_system}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {compareFields.map(field => (
                        <TableRow key={field}>
                          <TableCell sx={{ color: theme.palette.text.secondary, fontSize: '0.75rem', verticalAlign: 'top' }}>{label(field)}</TableCell>
                          {valueCell(field, 'A')}
                          {valueCell(field, 'B')}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              </Box>
            );
          })()}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMergeDialog(null)} disabled={saving}>Cancel</Button>
          <Button variant="contained" color="success" onClick={confirmMerge} startIcon={saving ? <CircularProgress size={16} /> : <CheckCircleIcon />} disabled={saving || !preview}>
            Confirm merge
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={rejectDialog != null} onClose={() => setRejectDialog(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Not a duplicate</DialogTitle>
        <DialogContent><Typography variant="body2" sx={{ mb: 2 }}>Mark as false positive: the two records stay separate.</Typography><TextField fullWidth multiline rows={2} label="Reason (optional)" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></DialogContent>
        <DialogActions><Button onClick={() => setRejectDialog(null)} disabled={saving}>Cancel</Button><Button variant="contained" color="error" onClick={confirmReject} startIcon={saving ? <CircularProgress size={16} /> : <CancelIcon />} disabled={saving}>Reject</Button></DialogActions>
      </Dialog>
    </Box>
  );
}

function empty(v: unknown) { return v === null || v === undefined || v === ''; }
