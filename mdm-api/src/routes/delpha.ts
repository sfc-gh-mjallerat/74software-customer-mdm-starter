import { Router } from 'express';
import crypto from 'crypto';
import pool from '../db.js';
import { asyncHandler } from '../asyncHandler.js';
import { CHECKS, type CheckType, type DelphaEnvelope, isConfigured, listTools, submit, result } from '../delpha.js';
import { createChangeRequest, FIELD_ROUTING } from './axway.js';

// Delpha checks on a Golden Record. Delpha proposes, the field-owning team decides:
// a finding never updates the record, it can only be raised as a change request (source DELPHA).

const router = Router();

const POLL_INTERVAL_MS = 3_000;
const POLL_MAX_MS = 15 * 60_000;
const inFlight = new Set<number>();

// Input properties each MCP tool accepts, read once from tools/list
let toolProps: Map<string, Set<string>> | null = null;
async function acceptedProps(tool: string): Promise<Set<string> | null> {
  if (!toolProps) {
    const tools = await listTools();
    toolProps = new Map(tools.map(t => [t.name, new Set(Object.keys((t.inputSchema as { properties?: object })?.properties ?? {}))]));
  }
  return toolProps.get(tool) ?? null;
}

function clean(o: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined && v !== ''
    && !(typeof v === 'object' && !Array.isArray(v) && Object.keys(clean(v as Record<string, unknown>)).length === 0))
    .map(([k, v]) => [k, typeof v === 'object' && !Array.isArray(v) ? clean(v as Record<string, unknown>) : v]));
}

function stableHash(type: string, input: unknown): string {
  const sort = (v: unknown): unknown => Array.isArray(v) ? v.map(sort)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sort((v as Record<string, unknown>)[k])])) : v;
  return crypto.createHash('sha256').update(type + JSON.stringify(sort(input))).digest('hex');
}

// Survivor record of a Golden Record: highest DQ score, same rule as the middleware read API
async function survivor(goldenId: string) {
  const r = await pool.query(
    `SELECT c.*, rc.name AS country_name FROM mdm.customer c LEFT JOIN mdm.ref_country rc ON rc.code = c.country_code
     WHERE c.golden_id = $1 AND c.is_deleted = false ORDER BY c.dq_score DESC NULLS LAST LIMIT 1`, [goldenId]);
  return r.rows[0] ?? null;
}

async function knownWebsite(goldenId: string, cust: Record<string, unknown>): Promise<string | null> {
  if (cust.website) return String(cust.website);
  const r = await pool.query(
    `SELECT result FROM mdm.delpha_check
     WHERE golden_id = $1 AND check_type = 'WEBSITE' AND status = 'DONE' ORDER BY completed_at DESC LIMIT 1`, [goldenId]);
  return foundValue(r.rows[0]?.result ?? null)?.value ?? null;
}

async function buildInput(type: CheckType, goldenId: string, cust: Record<string, unknown>): Promise<Record<string, unknown>> {
  const name = cust.legal_name as string;
  const country = (cust.country_name as string) || (cust.country_code as string);
  const website = await knownWebsite(goldenId, cust);
  switch (type) {
    case 'WEBSITE':
      return clean({ website: cust.website, name, country });
    case 'LEGAL_ID':
      return clean({ legal_id: cust.siren, name, website, address: { street: cust.address_line1, city: cust.city, postal_code: cust.postal_code, country } });
    case 'ULTIMATE_PARENT':
      if (!website) throw Object.assign(new Error('Ultimate parent needs a website: run the Website check first'), { status: 400 });
      return clean({ company_name: name, website, country });
    case 'LINKEDIN_COMPANY':
      return clean({ url: (cust.extended_attrs as Record<string, unknown> | null)?.linkedin_url, company_name: name, website, country });
  }
}

// Validation mode scores the input in normalized_value; search mode leaves it empty and ranks
// what it found in recommendations (best first)
export function foundValue(res: Record<string, unknown> | null): { value: string; score: number | null } | null {
  if (!res) return null;
  if (res.normalized_value) return { value: String(res.normalized_value), score: null };
  const top = (res.recommendations as Array<{ url?: string; score?: number }> | undefined)?.[0];
  return top?.url ? { value: top.url, score: top.score ?? null } : null;
}

interface Proposal { field_name: string; field_label: string; new_value: string; current_value: string | null; detail?: string }

function currentValue(cust: Record<string, unknown>, field: string): string | null {
  const v = field.startsWith('extended_attrs.')
    ? (cust.extended_attrs as Record<string, unknown> | null)?.[field.slice('extended_attrs.'.length)]
    : cust[field];
  return v == null ? null : String(v);
}

// Maps a finished Delpha result to governed MDM fields (only values that differ from the record)
function proposals(type: string, res: Record<string, unknown> | null, cust: Record<string, unknown> | null): Proposal[] {
  if (!res || !cust) return [];
  const out: Array<Omit<Proposal, 'field_label' | 'current_value'>> = [];
  const nv = res.normalized_value as string | undefined;
  const found = foundValue(res);
  const scoreNote = found?.score != null ? `match score ${Math.round(found.score * 100)}%` : undefined;
  if (type === 'WEBSITE' && found) out.push({ field_name: 'website', new_value: found.value, detail: scoreNote });
  if (type === 'LINKEDIN_COMPANY' && found) out.push({ field_name: 'extended_attrs.linkedin_url', new_value: found.value, detail: scoreNote });
  if (type === 'LEGAL_ID') {
    const match = res.match as Record<string, unknown> | undefined;
    if (nv) out.push({ field_name: 'siren', new_value: nv, detail: (res.legal_id_type as string) ?? undefined });
    if (match?.vat) out.push({ field_name: 'tax_id', new_value: String(match.vat) });
  }
  if (type === 'ULTIMATE_PARENT' && !res.is_self_ultimate) {
    const p = res.ultimate_parent as Record<string, unknown> | undefined;
    const parent = (p?.legal_name || p?.commercial_name) as string | undefined;
    if (parent) out.push({ field_name: 'extended_attrs.ultimate_parent', new_value: parent, detail: (p?.country as string) ?? undefined });
  }
  return out
    .map(p => ({ ...p, field_label: FIELD_ROUTING[p.field_name].label, current_value: currentValue(cust, p.field_name) }))
    .filter(p => (p.current_value ?? '') !== p.new_value);
}

// Delpha refuses a country with no supported registry before reserving credits (422 unsupported_registry):
// a definite answer, worth showing in plain words rather than as a raw tool error
function unsupportedRegistry(text: string, countryCode: string): string | null {
  if (!text.includes('unsupported_registry') && !/Unsupported registry/i.test(text)) return null;
  const country = text.match(/not currently supported for ([^.]+)\./)?.[1] ?? countryCode;
  const supported = text.match(/Supported countries: ([^.'"]+)/)?.[1]?.trim();
  return `Delpha has no company registry for ${country} yet, so no credits were used.${supported ? ` Covered countries: ${supported}.` : ''}`;
}

async function finish(id: number, status: 'DONE' | 'ERROR', env: DelphaEnvelope | null, error?: string) {
  await pool.query(
    `UPDATE mdm.delpha_check SET status = $2, result = $3, error = $4, completed_at = NOW() WHERE id = $1`,
    [id, status, env?.result ? JSON.stringify(env.result) : null, error ?? null]);
}

// Polls the paired result tool until the job finishes. Never re-submits.
async function poll(id: number, type: CheckType, jobId: string) {
  if (inFlight.has(id)) return;
  inFlight.add(id);
  const started = Date.now();
  try {
    while (Date.now() - started < POLL_MAX_MS) {
      let env: DelphaEnvelope;
      try { env = await result(type, jobId); } catch (e) {
        console.warn(`Delpha poll #${id} failed, retrying:`, (e as Error).message);
        await new Promise(r => setTimeout(r, POLL_INTERVAL_MS * 3));
        continue;
      }
      if (env.status === 'ERROR') { await finish(id, 'ERROR', env, `${env.code ?? 'error'}: ${env.message ?? ''}`); return; }
      if (env.status_code === 200) { await finish(id, 'DONE', env); return; }
      await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
    }
    console.warn(`Delpha poll #${id} still running after ${POLL_MAX_MS / 60000} min; will resume on next read`);
  } finally {
    inFlight.delete(id);
  }
}

function resumePending(rows: Array<{ id: number; status: string; job_id: string | null; check_type: CheckType }>) {
  for (const r of rows) if (r.status === 'RUNNING' && r.job_id && !inFlight.has(r.id)) void poll(r.id, r.check_type, r.job_id);
}

async function withProposals(rows: Array<Record<string, unknown>>) {
  const custs = new Map<string, Record<string, unknown> | null>();
  for (const r of rows) {
    const g = r.golden_id as string;
    if (!custs.has(g)) custs.set(g, await survivor(g));
    r.proposals = r.status === 'DONE' ? proposals(r.check_type as string, r.result as Record<string, unknown>, custs.get(g) ?? null) : [];
  }
  return rows;
}

// ------------------------------------------------------------------ routes

router.get('/status', asyncHandler(async (req, res) => {
  if (!isConfigured()) { res.json({ configured: false }); return; }
  if (req.query.tools) { res.json({ configured: true, tools: await listTools() }); return; }
  res.json({ configured: true, checks: Object.entries(CHECKS).map(([type, c]) => ({ type, label: c.label })) });
}));

router.get('/checks', asyncHandler(async (req, res) => {
  const goldenId = req.query.golden_id as string;
  if (!goldenId) { res.status(400).json({ error: 'golden_id is required' }); return; }
  const r = await pool.query(
    `SELECT DISTINCT ON (check_type) * FROM mdm.delpha_check WHERE golden_id = $1 ORDER BY check_type, created_at DESC`, [goldenId]);
  resumePending(r.rows);
  res.json(await withProposals(r.rows));
}));

router.post('/checks', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { golden_id, check_type } = req.body as { golden_id: string; check_type: CheckType };
  if (!CHECKS[check_type]) { res.status(400).json({ error: `Unknown check ${check_type}` }); return; }
  if (!isConfigured()) { res.status(503).json({ error: 'Delpha is not configured' }); return; }
  const cust = await survivor(golden_id);
  if (!cust) { res.status(404).json({ error: 'Golden Record not found' }); return; }

  let input: Record<string, unknown>;
  try { input = await buildInput(check_type, golden_id, cust); } catch (e) {
    res.status((e as { status?: number }).status ?? 500).json({ error: (e as Error).message }); return;
  }
  const tool = CHECKS[check_type].submit;
  const accepted = await acceptedProps(tool);
  if (!accepted) { res.status(502).json({ error: `Delpha MCP does not expose ${tool}` }); return; }
  input = Object.fromEntries(Object.entries(input).filter(([k]) => accepted.size === 0 || accepted.has(k)));
  const hash = stableHash(check_type, input);

  // Reserve the row first: a second click on the same input reuses the job instead of paying again
  const ins = await pool.query(
    `INSERT INTO mdm.delpha_check (golden_id, customer_id, check_type, tool_name, input, input_hash, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (check_type, input_hash) WHERE status <> 'ERROR' DO NOTHING RETURNING *`,
    [golden_id, cust.id, check_type, tool, JSON.stringify(input), hash, user]);
  if (!ins.rows.length) {
    const existing = await pool.query(
      `SELECT * FROM mdm.delpha_check WHERE check_type = $1 AND input_hash = $2 AND status <> 'ERROR'`, [check_type, hash]);
    const row = existing.rows[0];
    if (row.golden_id !== golden_id) {
      await pool.query('UPDATE mdm.delpha_check SET golden_id = $2, customer_id = $3 WHERE id = $1', [row.id, golden_id, cust.id]);
      row.golden_id = golden_id;
    }
    resumePending([row]);
    res.json({ ...(await withProposals([row]))[0], cached: true });
    return;
  }
  const row = ins.rows[0];

  let env: DelphaEnvelope;
  try { env = await submit(check_type, input); } catch (e) {
    const msg = (e as Error).message;
    const unsupported = unsupportedRegistry(msg, cust.country_code);
    if (unsupported) {
      await finish(row.id, 'ERROR', null, unsupported);
      res.status(422).json({ error: unsupported, code: 'unsupported_registry' }); return;
    }
    // The submission may or may not have reached Delpha: say so rather than silently retrying
    await finish(row.id, 'ERROR', null, `Submission outcome unknown (${msg}); check Developer → Logs in Delpha before retrying`);
    res.status(502).json({ error: 'Delpha submission failed', detail: msg }); return;
  }
  if (env.status === 'ERROR' || !env.job_id) {
    const unsupported = unsupportedRegistry(`${env.code ?? ''} ${env.message ?? ''}`, cust.country_code);
    if (unsupported) {
      await finish(row.id, 'ERROR', null, unsupported);
      res.status(422).json({ error: unsupported, code: 'unsupported_registry' }); return;
    }
    await finish(row.id, 'ERROR', env, `${env.code ?? 'error'}: ${env.message ?? 'no job_id returned'}`);
    res.status(502).json({ error: env.message ?? 'Delpha rejected the request', code: env.code }); return;
  }
  const upd = await pool.query('UPDATE mdm.delpha_check SET job_id = $2 WHERE id = $1 RETURNING *', [row.id, env.job_id]);
  void poll(row.id, check_type, env.job_id);
  res.status(202).json({ ...upd.rows[0], proposals: [] });
}));

router.post('/checks/:id/propose', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { field_name } = req.body as { field_name: string };
  const r = await pool.query('SELECT * FROM mdm.delpha_check WHERE id = $1', [req.params.id]);
  const check = r.rows[0];
  if (!check || check.status !== 'DONE') { res.status(404).json({ error: 'No finished Delpha check' }); return; }
  const cust = await survivor(check.golden_id);
  const p = proposals(check.check_type, check.result, cust).find(x => x.field_name === field_name);
  if (!p || !cust) { res.status(400).json({ error: `No Delpha proposal for ${field_name}` }); return; }
  const res0 = check.result as Record<string, unknown>;
  const top = (res0.recommendations as Array<{ score?: number; metadata?: { source_url?: string } }> | undefined)?.[0];
  const searched = !res0.normalized_value && !!top;
  const out = await createChangeRequest(user, {
    customer_id: cust.id, field_name, new_value: p.new_value, source_system: 'DELPHA',
    evidence: {
      check_id: check.id, job_id: check.job_id, check_type: check.check_type, tool: check.tool_name,
      mode: searched ? 'search' : 'validation',
      // Input scores rate the value sent to Delpha; in search mode the match score rates what was found
      scores: searched ? null : res0.scores ?? null, match_score: searched ? top?.score ?? null : null,
      confidence: res0.confidence ?? null,
      source_url: res0.source_url ?? (searched ? top?.metadata?.source_url ?? null : null), evidence_summary: res0.evidence_summary ?? null,
    },
  });
  res.status(out.status).json(out.body);
}));

export default router;
