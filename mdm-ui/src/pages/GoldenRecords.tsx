import { useState, useEffect } from 'react';
import {
  Box, Typography, Card, CardContent, Chip, TextField, InputAdornment, Tabs, Tab,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Paper,
  Dialog, DialogTitle, DialogContent, IconButton, CircularProgress, Tooltip, alpha,
  useTheme,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import MergeIcon from '@mui/icons-material/MergeType';
import LinkIcon from '@mui/icons-material/Link';
import HistoryIcon from '@mui/icons-material/History';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import CloseIcon from '@mui/icons-material/Close';
import StageChip from '../components/StageChip';
import DqScoreBar from '../components/DqScoreBar';
import DelphaPanel from '../components/DelphaPanel';
import { goldenApi } from '../api/client';
import type { GoldenRecord, GoldenRecordDetail } from '../types/models';
import PageHeader from '../components/common/PageHeader';
import PageIcon from '@mui/icons-material/WorkspacePremium';

export default function GoldenRecords() {
  const theme = useTheme();
  const [records, setRecords] = useState<GoldenRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState(0);
  const [search, setSearch] = useState('');
  const [detail, setDetail] = useState<GoldenRecordDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);

  useEffect(() => { loadData(); }, []);

  async function loadData() {
    setLoading(true);
    try { setRecords(await goldenApi.list()); } catch (e) { console.error(e); }
    setLoading(false);
  }

  const entityType = tab === 0 ? 'CUSTOMER' : 'PRODUCT';
  const filtered = records
    .filter(r => r.entity_type === entityType)
    .filter(r => !search || r.golden_name?.toLowerCase().includes(search.toLowerCase()) || r.golden_id.toLowerCase().includes(search.toLowerCase()));

  async function openDetail(goldenId: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    try { setDetail(await goldenApi.get(goldenId)); } catch (e) { console.error(e); }
    setDetailLoading(false);
  }

  const custCount = records.filter(r => r.entity_type === 'CUSTOMER').length;
  const prodCount = records.filter(r => r.entity_type === 'PRODUCT').length;

  return (
    <Box>
      <PageHeader eyebrow="Master data" title="Golden Records" icon={<PageIcon />} subtitle="Unified master records with source system cross-references and merge history" />

      <Tabs value={tab} onChange={(_, v) => { setTab(v); setSearch(''); }} sx={{ mb: 2 }}>
        <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Customers<Chip size="small" label={custCount} color="primary" sx={{ height: 18, fontSize: '0.65rem' }} /></Box>} />
        <Tab label={<Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>Products<Chip size="small" label={prodCount} color="secondary" sx={{ height: 18, fontSize: '0.65rem' }} /></Box>} />
      </Tabs>

      <TextField
        size="small" placeholder={`Search ${entityType.toLowerCase()} golden records...`}
        value={search} onChange={e => setSearch(e.target.value)} sx={{ mb: 2, width: 400 }}
        InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> }}
      />

      {loading ? <CircularProgress /> : filtered.length === 0 ? (
        <Card><CardContent><Typography color="text.secondary">
          No golden records found. Golden IDs are assigned when records are merged via Match & Merge.
        </Typography></CardContent></Card>
      ) : (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Golden ID</TableCell>
                <TableCell>Name</TableCell>
                <TableCell>Stage</TableCell>
                <TableCell>DQ Score</TableCell>
                <TableCell align="center">Sources</TableCell>
                <TableCell align="center">Merged</TableCell>
                <TableCell>Source Systems</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {filtered.map(r => (
                <TableRow
                  key={r.golden_id} hover sx={{ cursor: 'pointer' }}
                  onClick={() => openDetail(r.golden_id)}
                >
                  <TableCell>
                    <Chip icon={<LinkIcon />} label={r.golden_id} size="small" variant="outlined"
                      sx={{ fontFamily: 'monospace', fontSize: '0.75rem' }} />
                  </TableCell>
                  <TableCell><Typography variant="body2" fontWeight={600}>{r.golden_name}</Typography></TableCell>
                  <TableCell><StageChip stage={r.lifecycle_stage} /></TableCell>
                  <TableCell>{r.dq_score != null && <DqScoreBar value={r.dq_score} />}</TableCell>
                  <TableCell align="center">
                    <Chip label={r.active_count} size="small" color="success" variant="outlined" />
                  </TableCell>
                  <TableCell align="center">
                    <Chip label={r.merged_count} size="small" color="default" variant="outlined"
                      icon={<MergeIcon />} />
                  </TableCell>
                  <TableCell>
                    {r.sources.map((s: { source_system: string }, i: number) => (
                      <Chip key={i} label={s.source_system} size="small" sx={{ mr: 0.5, mb: 0.5 }}
                        variant="outlined" />
                    ))}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onClose={() => setDetailOpen(false)} maxWidth="lg" fullWidth>
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <AccountTreeIcon />
          Golden Record {detail?.golden_id}
          <Box flex={1} />
          <IconButton onClick={() => setDetailOpen(false)}><CloseIcon /></IconButton>
        </DialogTitle>
        <DialogContent dividers>
          {detailLoading ? <Box textAlign="center" py={4}><CircularProgress /></Box> : detail ? (
            <Box>
              {/* Survivor card */}
              <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                <CheckCircleIcon fontSize="small" color="success" sx={{ verticalAlign: 'middle', mr: 0.5 }} />
                Survivor Record
              </Typography>
              <Card variant="outlined" sx={{ mb: 3, bgcolor: alpha(theme.palette.success.main, 0.04) }}>
                <CardContent>
                  <SurvivorFields entity={{ ...detail.survivor }} entityType={detail.entity_type} />
                </CardContent>
              </Card>

              {detail.entity_type === 'CUSTOMER' && <DelphaPanel goldenId={detail.golden_id} />}

              {/* Cross-reference table */}
              <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                <LinkIcon fontSize="small" sx={{ verticalAlign: 'middle', mr: 0.5 }} />
                Cross-References ({detail.xrefs.length} source records)
              </Typography>
              <TableContainer component={Paper} variant="outlined" sx={{ mb: 3 }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>Source System</TableCell>
                      <TableCell>Source ID</TableCell>
                      <TableCell>Record ID</TableCell>
                      <TableCell>Status</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {detail.xrefs.map(x => (
                      <TableRow key={x.id}>
                        <TableCell><Chip label={x.source_system} size="small" variant="outlined" /></TableCell>
                        <TableCell sx={{ fontFamily: 'monospace' }}>{x.source_id}</TableCell>
                        <TableCell sx={{ fontFamily: 'monospace', fontSize: '0.7rem' }}>{x.id}</TableCell>
                        <TableCell>
                          {x.is_survivor ? (
                            <Chip icon={<CheckCircleIcon />} label="Survivor" size="small" color="success" />
                          ) : (
                            <Chip icon={<CancelIcon />} label="Merged" size="small" color="default" />
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>

              {/* Merge history with survivorship */}
              {detail.merge_history.length > 0 && (<>
                <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                  <MergeIcon fontSize="small" sx={{ verticalAlign: 'middle', mr: 0.5 }} />
                  Merge History
                </Typography>
                {detail.merge_history.map(mh => (
                  <Card key={mh.id} variant="outlined" sx={{ mb: 2 }}>
                    <CardContent>
                      <Box display="flex" alignItems="center" gap={1} mb={1}>
                        <Chip label={mh.survivor_name || mh.survivor_id} size="small" color="success" />
                        <Typography variant="body2" color="text.secondary">&larr; merged with &rarr;</Typography>
                        <Chip label={mh.merged_name || mh.merged_id} size="small"
                          sx={{ textDecoration: 'line-through', opacity: 0.7 }} />
                        <Box flex={1} />
                        <Typography variant="caption" color="text.secondary">
                          by {mh.merged_by} on {new Date(mh.merged_at).toLocaleString()}
                        </Typography>
                      </Box>
                      {mh.survivorship && (
                        <Box display="flex" flexWrap="wrap" gap={0.5}>
                          {Object.entries(mh.survivorship).map(([field, info]) => (
                            <Tooltip key={field} title={`Value: ${String(info.value ?? 'null')}`}>
                              <Chip label={`${field}: ${info.source}`} size="small" variant="outlined"
                                sx={{ fontSize: '0.7rem' }} />
                            </Tooltip>
                          ))}
                        </Box>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </>)}

              {/* Audit trail */}
              {detail.audit_trail.length > 0 && (<>
                <Typography variant="subtitle1" fontWeight={700} gutterBottom>
                  <HistoryIcon fontSize="small" sx={{ verticalAlign: 'middle', mr: 0.5 }} />
                  Audit Trail
                </Typography>
                <Box sx={{ maxHeight: 300, overflow: 'auto' }}>
                  <Table size="small">
                    <TableHead>
                      <TableRow>
                        <TableCell>When</TableCell>
                        <TableCell>Action</TableCell>
                        <TableCell>By</TableCell>
                        <TableCell>Changes</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {detail.audit_trail.map(a => (
                        <TableRow key={a.id}>
                          <TableCell sx={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                            {new Date(a.performed_at).toLocaleString()}
                          </TableCell>
                          <TableCell>
                            <Chip label={a.action} size="small" variant="outlined"
                              color={a.action === 'INSERT' ? 'success' : a.action === 'DELETE' ? 'error' : 'warning'} />
                          </TableCell>
                          <TableCell sx={{ fontSize: '0.75rem' }}>{a.performed_by}</TableCell>
                          <TableCell sx={{ fontSize: '0.7rem' }}>
                            {a.changed_fields ? Object.keys(a.changed_fields).join(', ') : '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              </>)}
            </Box>
          ) : null}
        </DialogContent>
      </Dialog>
    </Box>
  );
}

function SurvivorFields({ entity, entityType }: { entity: Record<string, unknown>; entityType: string }) {
  const fields = entityType === 'CUSTOMER'
    ? ['legal_name', 'trade_name', 'tax_id', 'duns_number', 'siren', 'siret', 'address_line1', 'city', 'postal_code', 'country_code', 'phone', 'email', 'website', 'customer_type', 'segment', 'industry_code', 'source_system', 'source_id']
    : ['name', 'sku', 'ean', 'brand', 'manufacturer', 'short_desc', 'list_price', 'currency_code', 'product_type', 'esg_rating', 'source_system', 'source_id'];

  return (
    <Box display="flex" flexWrap="wrap" gap={1}>
      {fields.map(f => {
        const val = entity[f];
        if (val == null || val === '') return null;
        return (
          <Chip key={f} label={`${f}: ${String(val)}`} size="small" variant="outlined"
            sx={{ fontSize: '0.75rem' }} />
        );
      })}
    </Box>
  );
}
