import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box, Typography, Card, CardContent, Chip, alpha, Button, Grid2 as Grid, useTheme,
  Snackbar, Alert, Dialog, DialogTitle, DialogContent, DialogActions, TextField, CircularProgress,
  Tabs, Tab, InputAdornment, ToggleButtonGroup, ToggleButton, Tooltip, IconButton,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import SearchIcon from '@mui/icons-material/Search';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import StageChip from '../components/StageChip';
import DqScoreBar from '../components/DqScoreBar';
import { matchApi, customersApi, productsApi } from '../api/client';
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
function fieldColor(value: unknown): string {
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  if (!isNaN(n)) return n >= 0.999 ? SCORE_HIGH : n >= 0.8 ? SCORE_MID : SCORE_LOW;
  const v = String(value).toUpperCase();
  if (v === 'MATCH') return SCORE_HIGH;
  if (v === 'MISMATCH') return SCORE_LOW;
  return NEUTRAL;
}
const CASCADE_LABELS: Record<string, string> = {
  CASCADE_DUNS: 'DUNS · 100%', CASCADE_VAT: 'VAT · 80%', CASCADE_REG_NO: 'Registration No. · 80%', CASCADE_NAME: 'Account Name · 20%',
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
    const baseLabel = base.charAt(0) + base.slice(1).toLowerCase();
    return `${baseLabel} → LLM`;
  }
  return method;
}

function EntityCard({ entityType, entity }: { entityType: string; entity: Customer | Product | null }) {
  const theme = useTheme();
  if (!entity) return <Typography variant="body2">Unknown entity</Typography>;
  const isCustomer = entityType === 'CUSTOMER';
  const name = isCustomer ? (entity as Customer).legal_name : (entity as Product).name;
  return (
    <Card sx={{ bgcolor: alpha(theme.palette.text.primary, 0.02) }}>
      <CardContent>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}><StageChip stage={entity.lifecycle_stage} /><Chip label={entity.source_system} size="small" variant="outlined" sx={{ fontSize: '0.65rem' }} /></Box>
        <Typography variant="body1" sx={{ fontWeight: 600, mb: 1 }}>{name}</Typography>
        {isCustomer ? (
          <Box>{[['Tax ID', (entity as Customer).tax_id], ['City', (entity as Customer).city], ['Country', (entity as Customer).country_code], ['Segment', (entity as Customer).segment]].map(([l, v]) => (
            <Box key={l as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.3 }}><Typography variant="caption" sx={{ color: theme.palette.text.secondary }}>{l}</Typography><Typography variant="caption">{(v as string) ?? '-'}</Typography></Box>
          ))}</Box>
        ) : (
          <Box>{[['SKU', (entity as Product).sku], ['EAN', (entity as Product).ean], ['Brand', (entity as Product).brand], ['Price', (entity as Product).list_price ? `€${Number((entity as Product).list_price).toFixed(2)}` : null]].map(([l, v]) => (
            <Box key={l as string} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.3 }}><Typography variant="caption" sx={{ color: theme.palette.text.secondary }}>{l}</Typography><Typography variant="caption">{(v as string) ?? '-'}</Typography></Box>
          ))}</Box>
        )}
        <Box sx={{ mt: 1 }}><DqScoreBar value={entity.dq_score != null ? parseFloat(String(entity.dq_score)) : null} label="DQ" /></Box>
      </CardContent>
    </Card>
  );
}

export default function MatchMerge() {
  const theme = useTheme();
  const { canEdit } = useUser();
  const [matches, setMatches] = useState<MatchCandidate[]>([]);
  const [entities, setEntities] = useState<Record<string, Customer | Product>>({});
  const [loading, setLoading] = useState(true);
  const [snack, setSnack] = useState<{ msg: string; severity: 'success' | 'warning' | 'info' | 'error' } | null>(null);
  const [rejectDialog, setRejectDialog] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [mergeDialog, setMergeDialog] = useState<MatchCandidate | null>(null);
  const [mergeSurvivor, setMergeSurvivor] = useState<'A' | 'B'>('A');
  const [fieldPicks, setFieldPicks] = useState<Record<string, 'A' | 'B'>>({});
  const [saving, setSaving] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [enrichingId, setEnrichingId] = useState<number | null>(null);
  const [hasScanned, setHasScanned] = useState(false);
  const [tab, setTab] = useState(0);
  const [searchCustomer, setSearchCustomer] = useState('');
  const [searchProduct, setSearchProduct] = useState('');

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [matchData, custs, prods] = await Promise.all([matchApi.list(), customersApi.list(), productsApi.list()]);
      setMatches(matchData);
      const map: Record<string, Customer | Product> = {};
      custs.forEach(c => { map[c.id] = c; });
      prods.forEach(p => { map[p.id] = p; });
      setEntities(map);
    } catch (e) { setSnack({ msg: `Failed to load: ${(e as Error).message}`, severity: 'error' }); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { fetchData(); }, [fetchData]);

  const pending = matches.filter(m => m.status === 'PENDING').filter(m => entities[m.entity_id_a] || entities[m.entity_id_b]);

  const customerPending = useMemo(() => pending.filter(m => m.entity_type === 'CUSTOMER'), [pending]);
  const productPending = useMemo(() => pending.filter(m => m.entity_type === 'PRODUCT'), [pending]);

  const filterMatches = useCallback((list: MatchCandidate[], search: string) => {
    if (!search.trim()) return list;
    const q = search.toLowerCase();
    return list.filter(m => {
      const a = entities[m.entity_id_a];
      const b = entities[m.entity_id_b];
      const nameA = a ? (m.entity_type === 'CUSTOMER' ? (a as Customer).legal_name : (a as Product).name) : '';
      const nameB = b ? (m.entity_type === 'CUSTOMER' ? (b as Customer).legal_name : (b as Product).name) : '';
      const method = m.match_method.toLowerCase();
      return nameA.toLowerCase().includes(q) || nameB.toLowerCase().includes(q) || method.includes(q)
        || String(m.match_score).includes(q);
    });
  }, [entities]);

  const filteredCustomers = useMemo(() => filterMatches(customerPending, searchCustomer), [filterMatches, customerPending, searchCustomer]);
  const filteredProducts = useMemo(() => filterMatches(productPending, searchProduct), [filterMatches, productPending, searchProduct]);
  const currentList = tab === 0 ? filteredCustomers : filteredProducts;
  const currentSearch = tab === 0 ? searchCustomer : searchProduct;
  const setCurrentSearch = tab === 0 ? setSearchCustomer : setSearchProduct;

  const openMergeDialog = (match: MatchCandidate) => {
    const eA = entities[match.entity_id_a];
    const eB = entities[match.entity_id_b];
    const aScore = parseFloat(String(eA?.dq_score)) || 0;
    const bScore = parseFloat(String(eB?.dq_score)) || 0;
    const defaultSurvivor: 'A' | 'B' = aScore >= bScore ? 'A' : 'B';
    setMergeSurvivor(defaultSurvivor);
    setFieldPicks({});
    setMergeDialog(match);
  };

  const confirmMerge = async () => {
    if (!mergeDialog) return;
    try {
      setSaving(true);
      const survivorId = mergeSurvivor === 'A' ? mergeDialog.entity_id_a : mergeDialog.entity_id_b;
      const result = await matchApi.resolve(mergeDialog.id, 'CONFIRMED', {
        survivor_id: survivorId,
        field_overrides: Object.keys(fieldPicks).length > 0 ? fieldPicks : undefined,
      }) as unknown as { survivor_name?: string; loser_name?: string; golden_id?: string; fields_enriched?: number };
      setMatches(prev => prev.map(m => m.id === mergeDialog.id ? { ...m, status: 'MERGED' } : m));
      const msg = result.survivor_name
        ? `Merged into "${result.survivor_name}" (golden: ${result.golden_id}) — "${result.loser_name}" soft-deleted, ${result.fields_enriched} fields enriched`
        : 'Merge completed';
      setSnack({ msg, severity: 'success' });
      setMergeDialog(null);
    } catch (e) { setSnack({ msg: `Merge failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };

  const confirmReject = async () => {
    if (rejectDialog == null) return;
    try {
      setSaving(true);
      await matchApi.resolve(rejectDialog, 'REJECTED');
      setMatches(prev => prev.map(m => m.id === rejectDialog ? { ...m, status: 'REJECTED' } : m));
      setSnack({ msg: 'Match rejected', severity: 'warning' });
      setRejectDialog(null); setRejectReason('');
    } catch (e) { setSnack({ msg: `Reject failed: ${(e as Error).message}`, severity: 'error' }); }
    finally { setSaving(false); }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Box>
          <Typography variant="h4" gutterBottom>Match & Merge</Typography>
          <Typography variant="subtitle1">{pending.length} pending pair{pending.length !== 1 ? 's' : ''} {loading && <CircularProgress size={14} sx={{ ml: 1 }} />}</Typography>
        </Box>
        {canEdit && <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant="contained" startIcon={scanning ? <CircularProgress size={16} /> : <SearchIcon />} disabled={scanning || enriching} onClick={async () => {
            setScanning(true);
            setSnack({ msg: 'Scanning: fuzzy + composite rules...', severity: 'info' });
            try {
              const result = await matchApi.scan();
              const total = result.results.reduce((s, r) => s + r.stage0_fuzzy + r.stage1_composite, 0);
              await fetchData();
              setSnack({ msg: `Scan complete: ${total} candidate${total !== 1 ? 's' : ''} (${result.results.map(r => `${r.type}: ${r.stage0_fuzzy} fuzzy, ${r.stage1_composite} composite`).join('; ')})`, severity: 'success' });
            } catch (e) { setSnack({ msg: `Scan failed: ${(e as Error).message}`, severity: 'error' }); }
            finally { setScanning(false); setHasScanned(true); }
          }}>Scan for Matches</Button>
          <Button variant="outlined" startIcon={enriching ? <CircularProgress size={16} /> : <AutoFixHighIcon />} disabled={scanning || enriching || pending.length === 0} sx={{ color: '#AB47BC', borderColor: '#AB47BC' }} onClick={async () => {
            setEnriching(true);
            setSnack({ msg: 'AI Dedup: embedding similarity + LLM judge on all candidates...', severity: 'info' });
            try {
              const result = await matchApi.enrich();
              const total = result.results.reduce((s, r) => s + r.embedding + r.llm, 0);
              await fetchData();
              setSnack({ msg: `AI Dedup complete: ${total} update${total !== 1 ? 's' : ''} (${result.results.map(r => `${r.type}: ${r.embedding} embedding, ${r.llm} LLM`).join('; ')})`, severity: 'success' });
            } catch (e) { setSnack({ msg: `AI Dedup failed: ${(e as Error).message}`, severity: 'error' }); }
            finally { setEnriching(false); }
          }}>AI Dedup All</Button>
        </Box>}
      </Box>

      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 2 }}>
        <Tabs value={tab} onChange={(_, v) => setTab(v)}>
          <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Customers<Chip size="small" label={customerPending.length} color="warning" sx={{ height: 18, fontSize: '0.65rem' }} /></Box>} />
          <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Products<Chip size="small" label={productPending.length} color="warning" sx={{ height: 18, fontSize: '0.65rem' }} /></Box>} />
        </Tabs>
      </Box>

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
          {hasScanned
            ? <Typography variant="h6" sx={{ color: theme.palette.text.secondary }}>
                {currentSearch ? 'No matches found for this search' : `No duplicate ${tab === 0 ? 'customer' : 'product'} candidates`}
              </Typography>
            : <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
                <Typography variant="h6" sx={{ color: theme.palette.text.secondary }}>Click "Scan for Matches" to detect potential duplicates</Typography>
              </Box>}
        </Card>
      )}

      {currentList.map((match) => (
        <Card key={match.id} sx={{ mb: 3, border: `1px solid ${alpha('#FFA726', 0.2)}` }}>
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
                    if (result.status === 'already_enriched') { setSnack({ msg: 'Already enriched by AI', severity: 'info' }); }
                    else { setSnack({ msg: `AI Dedup: ${result.candidate.match_method} → ${result.candidate.match_score}%`, severity: 'success' }); }
                    await fetchData();
                  } catch (e) { setSnack({ msg: `AI Dedup failed: ${(e as Error).message}`, severity: 'error' }); }
                  finally { setEnrichingId(null); }
                }}>AI Dedup</Button>}
                {canEdit && <Button variant="contained" color="success" startIcon={<CheckCircleIcon />} size="small" onClick={() => openMergeDialog(match)}>Merge</Button>}
                {canEdit && <Button variant="outlined" color="error" startIcon={<CancelIcon />} size="small" onClick={() => { setRejectDialog(match.id); setRejectReason(''); }}>Reject</Button>}
              </Box>
            </Box>
            <Grid container spacing={2} alignItems="stretch">
              <Grid size={{ xs: 12, md: 5 }}><EntityCard entityType={match.entity_type} entity={entities[match.entity_id_a] || null} /></Grid>
              <Grid size={{ xs: 12, md: 2 }} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                <CompareArrowsIcon sx={{ fontSize: 40, color: alpha(theme.palette.text.primary, 0.2), mb: 1 }} />
                <Typography variant="overline" sx={{ color: theme.palette.text.secondary }}>Match Fields</Typography>
                {Object.entries(match.match_fields).filter(([f]) => !f.startsWith('llm_') && !f.startsWith('original_')).map(([f, s]) => { const n = typeof s === 'number' ? s : parseFloat(String(s)); const c = fieldColor(s); return <Chip key={f} label={`${f}: ${!isNaN(n) ? (n * 100).toFixed(0) + '%' : String(s)}`} size="small" sx={{ mb: 0.5, fontSize: '0.65rem', bgcolor: alpha(c, 0.15), color: c }} />; })}
                {match.match_fields.llm_reasoning ? (
                  <Box sx={{ mt: 1, p: 1, bgcolor: alpha('#AB47BC', 0.06), borderRadius: 1, border: `1px solid ${alpha('#AB47BC', 0.2)}` }}>
                    <Typography variant="caption" sx={{ color: '#AB47BC', fontWeight: 600, display: 'block', mb: 0.3 }}>AI Reasoning</Typography>
                    {Boolean(match.match_fields.original_method) && <Typography variant="caption" sx={{ color: '#FF9800', fontSize: '0.65rem', display: 'block', mb: 0.3 }}>Originally detected by {String(match.match_fields.original_method)} at {String(match.match_fields.original_score)}%</Typography>}
                    <Typography variant="caption" sx={{ color: theme.palette.text.secondary, fontSize: '0.7rem' }}>{String(match.match_fields.llm_reasoning)}</Typography>
                  </Box>
                ) : null}
              </Grid>
              <Grid size={{ xs: 12, md: 5 }}><EntityCard entityType={match.entity_type} entity={entities[match.entity_id_b] || null} /></Grid>
            </Grid>
          </CardContent>
        </Card>
      ))}

      <Dialog open={!!mergeDialog} onClose={() => setMergeDialog(null)} maxWidth="md" fullWidth>
        <DialogTitle>Merge — Survivorship Rules</DialogTitle>
        <DialogContent>
          {mergeDialog && (() => {
            const eA = entities[mergeDialog.entity_id_a];
            const eB = entities[mergeDialog.entity_id_b];
            if (!eA || !eB) return <Typography>Loading entities...</Typography>;
            const isCustomer = mergeDialog.entity_type === 'CUSTOMER';
            const nameCol = isCustomer ? 'legal_name' : 'name';
            const nameA = String(Object.fromEntries(Object.entries(eA))[nameCol] || '');
            const nameB = String(Object.fromEntries(Object.entries(eB))[nameCol] || '');
            const aScore = parseFloat(String(eA.dq_score)) || 0;
            const bScore = parseFloat(String(eB.dq_score)) || 0;

            const compareFields = isCustomer
              ? ['legal_name', 'trade_name', 'tax_id', 'duns_number', 'siren', 'siret', 'address_line1', 'city', 'postal_code', 'country_code', 'phone', 'email', 'website', 'customer_type', 'segment', 'industry_code', 'lifecycle_stage']
              : ['name', 'sku', 'ean', 'short_desc', 'brand', 'manufacturer', 'list_price', 'currency_code', 'product_type', 'esg_rating', 'weight_kg', 'lifecycle_stage'];

            const survivorSide = mergeSurvivor;
            const survivorEntity = survivorSide === 'A' ? eA : eB;
            const loserEntity = survivorSide === 'A' ? eB : eA;

            const getEffectivePick = (field: string): 'A' | 'B' => {
              if (fieldPicks[field]) return fieldPicks[field];
              const sVal = Object.fromEntries(Object.entries(survivorEntity))[field];
              const lVal = Object.fromEntries(Object.entries(loserEntity))[field];
              if ((sVal === null || sVal === '' || sVal === undefined) && lVal != null && lVal !== '') {
                return survivorSide === 'A' ? 'B' : 'A';
              }
              return survivorSide;
            };

            const handleSurvivorChange = (_: unknown, val: 'A' | 'B' | null) => {
              if (val) { setMergeSurvivor(val); setFieldPicks({}); }
            };

            const toggleField = (field: string) => {
              const current = fieldPicks[field] || survivorSide;
              const next = current === 'A' ? 'B' : 'A';
              if (next === survivorSide && !fieldPicks[field]) return;
              const newPicks = { ...fieldPicks };
              if (next === survivorSide) { delete newPicks[field]; } else { newPicks[field] = next; }
              setFieldPicks(newPicks);
            };

            const overrideCount = Object.keys(fieldPicks).length;

            return (
              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ mb: 2, display: 'block' }}>
                  Pick which record survives, then override individual fields if needed. The other record will be soft-deleted.
                </Typography>

                <Box sx={{ display: 'flex', gap: 2, mb: 2, alignItems: 'stretch' }}>
                  <Box
                    onClick={() => handleSurvivorChange(null, 'A')}
                    sx={{
                      flex: 1, p: 1.5, borderRadius: 1, cursor: 'pointer', transition: 'all 0.15s',
                      border: `2px solid ${survivorSide === 'A' ? '#66BB6A' : alpha(theme.palette.divider, 0.3)}`,
                      bgcolor: survivorSide === 'A' ? alpha('#66BB6A', 0.06) : 'transparent',
                      '&:hover': { borderColor: survivorSide === 'A' ? '#66BB6A' : alpha(theme.palette.divider, 0.6) },
                    }}
                  >
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                      <Chip label="A" size="small" sx={{ fontWeight: 700, bgcolor: survivorSide === 'A' ? '#66BB6A' : alpha(theme.palette.text.primary, 0.08), color: survivorSide === 'A' ? '#fff' : 'inherit', minWidth: 28 }} />
                      {survivorSide === 'A' && <Chip label="SURVIVOR" size="small" color="success" variant="outlined" sx={{ fontSize: '0.6rem', height: 18 }} />}
                      {survivorSide !== 'A' && <Chip label="will be deleted" size="small" sx={{ fontSize: '0.6rem', height: 18, opacity: 0.5, textDecoration: 'line-through' }} />}
                    </Box>
                    <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>{nameA}</Typography>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                      <StageChip stage={eA.lifecycle_stage} />
                      <Typography variant="caption" color="text.secondary">DQ: {aScore}%</Typography>
                    </Box>
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <Tooltip title="Swap survivor">
                      <IconButton size="small" onClick={() => handleSurvivorChange(null, survivorSide === 'A' ? 'B' : 'A')}>
                        <SwapHorizIcon />
                      </IconButton>
                    </Tooltip>
                  </Box>

                  <Box
                    onClick={() => handleSurvivorChange(null, 'B')}
                    sx={{
                      flex: 1, p: 1.5, borderRadius: 1, cursor: 'pointer', transition: 'all 0.15s',
                      border: `2px solid ${survivorSide === 'B' ? '#66BB6A' : alpha(theme.palette.divider, 0.3)}`,
                      bgcolor: survivorSide === 'B' ? alpha('#66BB6A', 0.06) : 'transparent',
                      '&:hover': { borderColor: survivorSide === 'B' ? '#66BB6A' : alpha(theme.palette.divider, 0.6) },
                    }}
                  >
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                      <Chip label="B" size="small" sx={{ fontWeight: 700, bgcolor: survivorSide === 'B' ? '#66BB6A' : alpha(theme.palette.text.primary, 0.08), color: survivorSide === 'B' ? '#fff' : 'inherit', minWidth: 28 }} />
                      {survivorSide === 'B' && <Chip label="SURVIVOR" size="small" color="success" variant="outlined" sx={{ fontSize: '0.6rem', height: 18 }} />}
                      {survivorSide !== 'B' && <Chip label="will be deleted" size="small" sx={{ fontSize: '0.6rem', height: 18, opacity: 0.5, textDecoration: 'line-through' }} />}
                    </Box>
                    <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>{nameB}</Typography>
                    <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                      <StageChip stage={eB.lifecycle_stage} />
                      <Typography variant="caption" color="text.secondary">DQ: {bScore}%</Typography>
                    </Box>
                  </Box>
                </Box>

                {overrideCount > 0 && (
                  <Box sx={{ mb: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Chip label={`${overrideCount} field override${overrideCount > 1 ? 's' : ''}`} size="small" color="warning" variant="outlined" sx={{ fontSize: '0.7rem' }} />
                    <Button size="small" variant="text" sx={{ fontSize: '0.7rem', textTransform: 'none' }} onClick={() => setFieldPicks({})}>Reset all</Button>
                  </Box>
                )}

                <Box sx={{ maxHeight: 380, overflow: 'auto', border: `1px solid ${theme.palette.divider}`, borderRadius: 1 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '2px solid #ddd', position: 'sticky', top: 0, background: theme.palette.background.paper, zIndex: 1 }}>
                        <th style={{ textAlign: 'left', padding: '8px', width: '18%' }}>Field</th>
                        <th style={{ textAlign: 'left', padding: '8px', width: '34%' }}>Record A</th>
                        <th style={{ textAlign: 'left', padding: '8px', width: '34%' }}>Record B</th>
                        <th style={{ textAlign: 'center', padding: '8px', width: '14%' }}>Pick</th>
                      </tr>
                    </thead>
                    <tbody>
                      {compareFields.map(field => {
                        const valA = Object.fromEntries(Object.entries(eA))[field];
                        const valB = Object.fromEntries(Object.entries(eB))[field];
                        const strA = valA != null && valA !== '' ? String(valA) : '';
                        const strB = valB != null && valB !== '' ? String(valB) : '';
                        const pick = getEffectivePick(field);
                        const isOverride = !!fieldPicks[field];
                        const bothEmpty = !strA && !strB;
                        const identical = strA === strB;

                        return (
                          <tr key={field} style={{ borderBottom: '1px solid #eee', background: isOverride ? alpha('#FFA726', 0.06) : 'transparent' }}>
                            <td style={{ padding: '6px 8px', fontFamily: 'monospace', fontSize: '0.72rem', color: theme.palette.text.secondary }}>{field}</td>
                            <td
                              onClick={() => { if (strA) { const newPicks = { ...fieldPicks }; if (survivorSide === 'A') { delete newPicks[field]; } else { newPicks[field] = 'A'; } setFieldPicks(newPicks); } }}
                              style={{
                                padding: '6px 8px',
                                cursor: strA ? 'pointer' : 'default',
                                fontWeight: pick === 'A' ? 600 : 400,
                                color: pick === 'A' ? theme.palette.text.primary : alpha(theme.palette.text.primary, 0.4),
                                background: pick === 'A' && !identical ? alpha('#66BB6A', 0.08) : 'transparent',
                                borderLeft: pick === 'A' && !identical ? '3px solid #66BB6A' : '3px solid transparent',
                              }}
                            >
                              {strA || <span style={{ color: '#ccc' }}>—</span>}
                            </td>
                            <td
                              onClick={() => { if (strB) { const newPicks = { ...fieldPicks }; if (survivorSide === 'B') { delete newPicks[field]; } else { newPicks[field] = 'B'; } setFieldPicks(newPicks); } }}
                              style={{
                                padding: '6px 8px',
                                cursor: strB ? 'pointer' : 'default',
                                fontWeight: pick === 'B' ? 600 : 400,
                                color: pick === 'B' ? theme.palette.text.primary : alpha(theme.palette.text.primary, 0.4),
                                background: pick === 'B' && !identical ? alpha('#66BB6A', 0.08) : 'transparent',
                                borderLeft: pick === 'B' && !identical ? '3px solid #66BB6A' : '3px solid transparent',
                              }}
                            >
                              {strB || <span style={{ color: '#ccc' }}>—</span>}
                            </td>
                            <td style={{ padding: '4px', textAlign: 'center' }}>
                              {bothEmpty ? (
                                <Typography variant="caption" sx={{ color: '#ccc' }}>—</Typography>
                              ) : identical ? (
                                <Chip label="same" size="small" variant="outlined" sx={{ fontSize: '0.6rem', height: 18, opacity: 0.5 }} />
                              ) : (
                                <ToggleButtonGroup size="small" exclusive value={pick} onChange={(_, v) => { if (v) toggleField(field); }} sx={{ height: 24 }}>
                                  <ToggleButton value="A" sx={{ fontSize: '0.65rem', px: 1, py: 0, fontWeight: pick === 'A' ? 700 : 400, color: pick === 'A' ? '#66BB6A' : undefined }}>A</ToggleButton>
                                  <ToggleButton value="B" sx={{ fontSize: '0.65rem', px: 1, py: 0, fontWeight: pick === 'B' ? 700 : 400, color: pick === 'B' ? '#66BB6A' : undefined }}>B</ToggleButton>
                                </ToggleButtonGroup>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </Box>
              </Box>
            );
          })()}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setMergeDialog(null)} disabled={saving}>Cancel</Button>
          <Button variant="contained" color="success" onClick={confirmMerge} startIcon={saving ? <CircularProgress size={16} /> : <CheckCircleIcon />} disabled={saving}>
            Confirm Merge
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog open={rejectDialog != null} onClose={() => setRejectDialog(null)} maxWidth="sm" fullWidth>
        <DialogTitle>Reject Match</DialogTitle>
        <DialogContent><Typography variant="body2" sx={{ mb: 2 }}>Mark as false positive.</Typography><TextField fullWidth multiline rows={2} label="Reason (optional)" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} /></DialogContent>
        <DialogActions><Button onClick={() => setRejectDialog(null)} disabled={saving}>Cancel</Button><Button variant="contained" color="error" onClick={confirmReject} startIcon={saving ? <CircularProgress size={16} /> : <CancelIcon />} disabled={saving}>Reject</Button></DialogActions>
      </Dialog>
      <Snackbar open={!!snack} autoHideDuration={3000} onClose={() => setSnack(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}><Alert severity={snack?.severity ?? 'success'} onClose={() => setSnack(null)} variant="filled">{snack?.msg}</Alert></Snackbar>
    </Box>
  );
}
