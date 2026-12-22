import { useState, useEffect, useMemo } from 'react';
import {
  Box, Typography, Card, Chip, alpha, CircularProgress, TextField, useTheme,
  InputAdornment, FormControl, InputLabel, Select, MenuItem, Button,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import EditIcon from '@mui/icons-material/Edit';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import FilterListIcon from '@mui/icons-material/FilterList';
import ClearIcon from '@mui/icons-material/Clear';
import { auditApi } from '../api/client';
import type { AuditEntry } from '../types/models';
import PageHeader from '../components/common/PageHeader';
import PageIcon from '@mui/icons-material/History';

const langNames: Record<string, string> = { fr: 'French', de: 'German', pl: 'Polish', es: 'Spanish', it: 'Italian', nl: 'Dutch', en: 'English' };

function formatTranslations(obj: Record<string, Record<string, string>>): React.ReactNode {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      {Object.entries(obj).map(([lang, fields]) => (
        <Box key={lang} sx={{ display: 'flex', gap: 1, alignItems: 'baseline' }}>
          <Typography variant="caption" sx={{ fontWeight: 700, minWidth: 50, color: 'text.secondary' }}>{langNames[lang] || lang.toUpperCase()}</Typography>
          <Typography variant="caption" sx={{ color: alpha('#fff', 0.6) }}>
            {Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join(' · ')}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

function isTranslationObj(v: unknown): v is Record<string, Record<string, string>> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
  return Object.values(v as Record<string, unknown>).every(inner => inner && typeof inner === 'object' && !Array.isArray(inner));
}

function formatValue(value: unknown): React.ReactNode {
  if (value === null || value === undefined) return 'null';
  if (isTranslationObj(value)) return formatTranslations(value);
  const s = typeof value === 'string' ? value : JSON.stringify(value);
  return s.length > 80 ? s.slice(0, 80) + '\u2026' : s;
}

const actionConfig: Record<string, { icon: typeof EditIcon; color: string }> = {
  INSERT: { icon: AddIcon, color: '#66BB6A' },
  UPDATE: { icon: EditIcon, color: '#9AC31C' },
  DELETE: { icon: DeleteIcon, color: '#EF5350' },
};

export default function AuditTrail() {
  const theme = useTheme();
  const fgMuted = theme.palette.text.secondary;
  const dividerColor = theme.palette.divider;
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [entityTypeFilter, setEntityTypeFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  useEffect(() => { auditApi.list().then(setEntries).catch(console.error).finally(() => setLoading(false)); }, []);

  const entityTypes = useMemo(() => [...new Set(entries.map(e => e.entity_type).filter(Boolean))].sort(), [entries]);
  const actions = useMemo(() => [...new Set(entries.map(e => e.action).filter(Boolean))].sort(), [entries]);

  const filtered = useMemo(() => {
    return entries.filter(e => {
      if (actionFilter !== 'ALL' && e.action !== actionFilter) return false;
      if (entityTypeFilter !== 'ALL' && e.entity_type !== entityTypeFilter) return false;
      if (search) {
        const q = search.toLowerCase();
        const nameMatch = e.entity_name?.toLowerCase().includes(q);
        const userMatch = e.performed_by?.toLowerCase().includes(q);
        const fieldMatch = e.changed_fields && Object.keys(e.changed_fields).some(f => f.toLowerCase().includes(q));
        if (!nameMatch && !userMatch && !fieldMatch) return false;
      }
      if (dateFrom) {
        const from = new Date(dateFrom);
        if (new Date(e.performed_at) < from) return false;
      }
      if (dateTo) {
        const to = new Date(dateTo);
        to.setDate(to.getDate() + 1);
        if (new Date(e.performed_at) >= to) return false;
      }
      return true;
    });
  }, [entries, search, actionFilter, entityTypeFilter, dateFrom, dateTo]);

  const activeFilters = [actionFilter !== 'ALL', entityTypeFilter !== 'ALL', !!dateFrom, !!dateTo, !!search].filter(Boolean).length;

  const clearFilters = () => { setSearch(''); setActionFilter('ALL'); setEntityTypeFilter('ALL'); setDateFrom(''); setDateTo(''); };

  if (loading) return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 10 }}><CircularProgress /></Box>;

  return (
    <Box>
      <PageHeader eyebrow="Operations" title="Audit Trail" icon={<PageIcon />} subtitle={<>{entries.length} entries — complete change history</>} />

      {/* Filters */}
      <Card sx={{ mb: 2, p: 2 }}>
        <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
          <TextField
            placeholder="Search by name, user, or field..."
            size="small"
            value={search}
            onChange={e => setSearch(e.target.value)}
            sx={{ minWidth: 260 }}
            InputProps={{ startAdornment: <InputAdornment position="start"><SearchIcon sx={{ color: fgMuted, fontSize: 18 }} /></InputAdornment> }}
          />
          <FormControl size="small" sx={{ minWidth: 120 }}>
            <InputLabel>Action</InputLabel>
            <Select value={actionFilter} label="Action" onChange={e => setActionFilter(e.target.value)}>
              <MenuItem value="ALL">All</MenuItem>
              {actions.map(a => <MenuItem key={a} value={a}>{a}</MenuItem>)}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 140 }}>
            <InputLabel>Entity Type</InputLabel>
            <Select value={entityTypeFilter} label="Entity Type" onChange={e => setEntityTypeFilter(e.target.value)}>
              <MenuItem value="ALL">All</MenuItem>
              {entityTypes.map(t => <MenuItem key={t} value={t}>{t}</MenuItem>)}
            </Select>
          </FormControl>
          <TextField
            size="small" type="date" label="From" value={dateFrom}
            onChange={e => setDateFrom(e.target.value)}
            InputLabelProps={{ shrink: true }} sx={{ width: 150 }}
          />
          <TextField
            size="small" type="date" label="To" value={dateTo}
            onChange={e => setDateTo(e.target.value)}
            InputLabelProps={{ shrink: true }} sx={{ width: 150 }}
          />
          {activeFilters > 0 && (
            <Button size="small" startIcon={<ClearIcon />} onClick={clearFilters} sx={{ color: fgMuted }}>
              Clear {activeFilters > 1 ? `(${activeFilters})` : ''}
            </Button>
          )}
          <Typography variant="caption" sx={{ ml: 'auto', color: fgMuted }}>
            <FilterListIcon sx={{ fontSize: 14, verticalAlign: 'middle', mr: 0.5 }} />
            {filtered.length} of {entries.length}
          </Typography>
        </Box>
      </Card>

      {/* Timeline */}
      <Card sx={{ p: 2 }}>
        {filtered.length === 0 && (
          <Box sx={{ textAlign: 'center', py: 6 }}>
            <Typography variant="body2" sx={{ color: fgMuted }}>No audit entries match your filters</Typography>
            <Button size="small" onClick={clearFilters} sx={{ mt: 1, color: '#9AC31C' }}>Clear filters</Button>
          </Box>
        )}
        {filtered.map((entry, idx) => {
          const config = actionConfig[entry.action] || actionConfig.UPDATE;
          const Icon = config.icon;
          return (
            <Box key={entry.id} sx={{ display: 'flex', gap: 2, position: 'relative' }}>
              <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 40 }}>
                <Box sx={{ width: 32, height: 32, borderRadius: '50%', bgcolor: alpha(config.color, 0.15), border: `2px solid ${config.color}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon sx={{ fontSize: 16, color: config.color }} /></Box>
                {idx < filtered.length - 1 && <Box sx={{ width: 2, flex: 1, bgcolor: dividerColor, my: 0.5 }} />}
              </Box>
              <Box sx={{ flex: 1, pb: 3 }}>
                <Typography variant="caption" sx={{ color: fgMuted, display: 'block', mb: 0.5 }}>{new Date(entry.performed_at).toLocaleString()}</Typography>
                <Card sx={{ bgcolor: alpha(theme.palette.text.primary, 0.02), p: 2 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                    <Chip label={entry.action} size="small" sx={{ fontSize: '0.65rem', bgcolor: alpha(config.color, 0.15), color: config.color }} />
                    <Chip label={entry.entity_type} size="small" variant="outlined" sx={{ fontSize: '0.65rem' }} />
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{entry.entity_name}</Typography>
                  </Box>
                  <Typography variant="caption" sx={{ color: fgMuted, display: 'block', mb: 1 }}>by {entry.performed_by}</Typography>
                  {entry.changed_fields && (
                    <Box sx={{ mt: 1 }}>
                      {Object.entries(entry.changed_fields).map(([field, change]) => (
                        <Box key={field} sx={{ display: 'flex', gap: 1, alignItems: field === 'translations' ? 'flex-start' : 'center', py: 0.5, borderBottom: `1px solid ${dividerColor}` }}>
                          <Typography variant="caption" sx={{ color: fgMuted, minWidth: 120, pt: field === 'translations' ? 0.5 : 0 }}>{field.replace(/_/g, ' ')}</Typography>
                          {field === 'translations' ? (
                            <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', flex: 1 }}>
                              <Box sx={{ flex: 1, p: 1, borderRadius: 1, bgcolor: alpha('#EF5350', 0.06), border: `1px solid ${alpha('#EF5350', 0.15)}` }}>{formatValue(change.old)}</Box>
                              <Typography variant="caption" sx={{ color: fgMuted, mt: 1 }}>{'\u2192'}</Typography>
                              <Box sx={{ flex: 1, p: 1, borderRadius: 1, bgcolor: alpha('#66BB6A', 0.06), border: `1px solid ${alpha('#66BB6A', 0.15)}` }}>{formatValue(change.new)}</Box>
                            </Box>
                          ) : (
                            <>
                              <Chip label={String(formatValue(change.old))} size="small" sx={{ fontSize: '0.6rem', bgcolor: alpha('#EF5350', 0.1), color: '#EF5350', textDecoration: 'line-through', maxWidth: 300 }} />
                              <Typography variant="caption" sx={{ color: fgMuted }}>{'\u2192'}</Typography>
                              <Chip label={String(formatValue(change.new))} size="small" sx={{ fontSize: '0.6rem', bgcolor: alpha('#66BB6A', 0.1), color: '#66BB6A', maxWidth: 300 }} />
                            </>
                          )}
                        </Box>
                      ))}
                    </Box>
                  )}
                </Card>
              </Box>
            </Box>
          );
        })}
      </Card>
    </Box>
  );
}
