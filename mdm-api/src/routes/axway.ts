import { Router } from 'express';
import pool, { getAppUser, withUser } from '../db.js';
import { asyncHandler } from '../asyncHandler.js';
import { loadConfig } from '../config.js';
import { cascadeAgainstStock, type AccountIdentity } from '../cascade.js';

// 74Software business flows: account intake from Salesforce, Finance decision,
// field-level change approvals (Finance / Sales), simulated sync to Salesforce + Workday,
// and a read API for the integration middleware.

const router = Router();

const SOURCES = ['SFDC_AXWAY', 'SFDC_SBS'] as const;

// Field -> approver (BR: Account Name -> Finance, Company Size -> Sales)
export const FIELD_ROUTING: Record<string, { label: string; approver: 'FINANCE' | 'SALES' }> = {
  legal_name: { label: 'Account Name', approver: 'FINANCE' },
  tax_id: { label: 'VAT Number', approver: 'FINANCE' },
  duns_number: { label: 'DUNS', approver: 'FINANCE' },
  siren: { label: 'Registration Number', approver: 'FINANCE' },
  address_line1: { label: 'Billing Address', approver: 'FINANCE' },
  city: { label: 'City', approver: 'FINANCE' },
  postal_code: { label: 'Postal Code', approver: 'FINANCE' },
  'extended_attrs.company_size': { label: 'Company Size', approver: 'SALES' },
  'extended_attrs.account_owner': { label: 'Account Owner', approver: 'SALES' },
  segment: { label: 'Segment', approver: 'SALES' },
  customer_type: { label: 'Customer Type', approver: 'SALES' },
  phone: { label: 'Phone', approver: 'SALES' },
  email: { label: 'Email', approver: 'SALES' },
  website: { label: 'Website', approver: 'SALES' },
  'extended_attrs.linkedin_url': { label: 'LinkedIn Page', approver: 'SALES' },
  'extended_attrs.ultimate_parent': { label: 'Ultimate Parent', approver: 'FINANCE' },
};

const INTAKE_FIELDS = ['legal_name', 'trade_name', 'tax_id', 'duns_number', 'siren', 'address_line1', 'city', 'postal_code',
  'country_code', 'phone', 'email', 'website', 'customer_type', 'segment', 'industry_code'] as const;

// Ready-made Salesforce payloads, one per outcome of the cascade
const SAMPLES = [
  { key: 'duns', label: 'Example Alder - DUNS known (100%)', source_system: 'SFDC_SBS', source_id: 'DEMO-IN-DUNS', legal_name: 'Example Alder', duns_number: '234567890', country_code: 'FRA' },
  { key: 'vat', label: 'Example Cedar - VAT only (80%)', source_system: 'SFDC_SBS', source_id: 'DEMO-IN-VAT', legal_name: 'Example Cedar', tax_id: 'FR DEMO 002', country_code: 'FRA' },
  { key: 'regno', label: 'Example Cypress - registration only (80%)', source_system: 'SFDC_AXWAY', source_id: 'DEMO-IN-REG', legal_name: 'Example Cypress', siren: 'REG DEMO 005', country_code: 'ITA' },
  { key: 'name', label: 'Example Juniper - name only (20%)', source_system: 'SFDC_SBS', source_id: 'DEMO-IN-NAME', legal_name: 'Example Juniper S.A.', country_code: 'FRA' },
  { key: 'new', label: 'ZXQ Unrelated - new Golden Record', source_system: 'SFDC_AXWAY', source_id: 'DEMO-IN-NEW', legal_name: 'ZXQ Unrelated Enterprise', duns_number: '456789012', tax_id: 'JPDEMO007', country_code: 'JPN' },
];

function approvalRole(email: string): 'FINANCE' | 'SALES' | 'ALL' | null {
  const u = loadConfig().users.find(x => x.email === email);
  return u?.approval_role ?? null;
}

function canApprove(email: string, approver: 'FINANCE' | 'SALES'): boolean {
  const r = approvalRole(email);
  return r === 'ALL' || r === approver;
}

async function stock(client: import('pg').PoolClient) {
  const r = await client.query(
    `SELECT id, golden_id, legal_name, duns_number, tax_id, siren, country_code, city, source_system, source_id
     FROM mdm.customer WHERE is_deleted = false AND golden_id IS NOT NULL AND lifecycle_stage <> 'ARCHIVED'`
  );
  return r.rows as Array<AccountIdentity & { id: string; golden_id: string; country_code: string; city: string; source_system: string; source_id: string }>;
}

type Payload = Record<string, unknown> & { source_system: string; source_id: string; legal_name: string; company_size?: string };

// New Golden Records start in DRAFT with an ONBOARDING workflow (Workflows page);
// records linked to an existing Golden Record are ACTIVE straight away.
async function insertSourceRecord(client: import('pg').PoolClient, p: Payload, goldenId: string, user: string, isNewGolden = false) {
  const values = INTAKE_FIELDS.map(f => (p[f] === '' ? null : p[f] ?? null));
  const ext: Record<string, unknown> = { [p.source_system === 'SFDC_AXWAY' ? 'sfdc_axway_id' : 'sfdc_sbs_id']: p.source_id };
  if (p.company_size) ext.company_size = p.company_size;
  const cols = INTAKE_FIELDS.join(', ');
  const ph = INTAKE_FIELDS.map((_, i) => `$${i + 1}`).join(', ');
  const n = INTAKE_FIELDS.length;
  const r = await client.query(
    `INSERT INTO mdm.customer (${cols}, source_system, source_id, golden_id, lifecycle_stage, extended_attrs, created_by, updated_by)
     VALUES (${ph}, $${n + 1}, $${n + 2}, $${n + 3}, $${n + 6}, $${n + 4}, $${n + 5}, $${n + 5}) RETURNING *`,
    [...values, p.source_system, p.source_id, goldenId, JSON.stringify(ext), user, isNewGolden ? 'DRAFT' : 'ACTIVE']
  );
  const id = r.rows[0].id;
  if (isNewGolden) {
    await client.query(
      `INSERT INTO mdm.workflow_instance (entity_type, entity_id, workflow_type, current_stage, assigned_to, priority, created_by)
       VALUES ('CUSTOMER', $1, 'ONBOARDING', 'DRAFT', $2, 'MEDIUM', $2)`,
      [id, user]
    );
  }
  // dq_score / completeness are set by the trg_customer_quality trigger
  return r.rows[0];
}

async function emit(client: import('pg').PoolClient, goldenId: string | null, customerId: string | null, target: string, type: string, payload: object, user: string) {
  await client.query(
    `INSERT INTO mdm.sync_event (golden_id, customer_id, target_system, event_type, payload, created_by) VALUES ($1, $2, $3, $4, $5, $6)`,
    [goldenId, customerId, target, type, JSON.stringify(payload), user]
  );
}

async function inTransaction<T>(user: string, fn: (client: import('pg').PoolClient) => Promise<T>): Promise<T> {
  return withUser(user, async (client) => {
    await client.query('BEGIN');
    try {
      const out = await fn(client);
      await client.query('COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  });
}

// ------------------------------------------------------------------ intake

router.get('/intake/samples', (_req, res) => { res.json(SAMPLES); });

router.get('/intake', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user);
  const params: unknown[] = [];
  let where = '';
  if (appUser.country_scope) { params.push(appUser.country_scope); where = `WHERE (i.payload->>'country_code') = ANY($1)`; }
  const r = await pool.query(
    `SELECT i.*, c.legal_name AS candidate_name, c.source_system AS candidate_source, c.country_code AS candidate_country
     FROM mdm.intake_request i LEFT JOIN mdm.customer c ON c.id = i.candidate_customer_id
     ${where} ORDER BY i.created_at DESC LIMIT 100`, params
  );
  res.json(r.rows);
}));

// Simulates the Salesforce -> Snowflake call made when an account is created in Salesforce
router.post('/intake', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const p = req.body as Payload;
  if (!SOURCES.includes(p.source_system as typeof SOURCES[number])) { res.status(400).json({ error: `source_system must be one of ${SOURCES.join(', ')}` }); return; }
  if (!p.source_id || !p.legal_name || !p.country_code) { res.status(400).json({ error: 'source_id, legal_name and country_code are required' }); return; }

  const out = await inTransaction(user, async (client) => {
    const dup = await client.query('SELECT golden_id FROM mdm.customer WHERE source_system = $1 AND source_id = $2', [p.source_system, p.source_id]);
    if (dup.rows.length) return { status: 409, body: { error: `Salesforce record ${p.source_id} is already linked to ${dup.rows[0].golden_id}` } };
    const pend = await client.query(`SELECT id FROM mdm.intake_request WHERE source_system = $1 AND source_id = $2 AND status = 'PENDING_FINANCE'`, [p.source_system, p.source_id]);
    if (pend.rows.length) return { status: 409, body: { error: `Salesforce record ${p.source_id} is already waiting for a Finance decision (#${pend.rows[0].id})` } };

    const { result, candidate } = cascadeAgainstStock({ legal_name: p.legal_name, duns_number: p.duns_number as string, tax_id: p.tax_id as string, siren: p.siren as string }, await stock(client));
    let status: string, goldenId: string | null = null, customerId: string | null = null;

    if (result.rule === 'DUNS' && candidate) {
      // 100% -> link to the existing Golden Record and return its ID to Salesforce
      status = 'AUTO_LINKED'; goldenId = candidate.golden_id ?? null;
      customerId = (await insertSourceRecord(client, p, goldenId!, user)).id;
      await emit(client, goldenId, customerId, p.source_system, 'GOLDEN_ID_RETURNED', { source_id: p.source_id, golden_id: goldenId, rule: 'DUNS' }, user);
    } else if (result.rule === 'NONE') {
      // No match -> new Golden Record, ID sent to Salesforce and Workday
      status = 'CREATED';
      goldenId = (await client.query('SELECT mdm.fn_next_golden_id() AS g')).rows[0].g;
      customerId = (await insertSourceRecord(client, p, goldenId!, user, true)).id;
      await emit(client, goldenId, customerId, p.source_system, 'GOLDEN_ID_RETURNED', { source_id: p.source_id, golden_id: goldenId, rule: 'NONE' }, user);
      await emit(client, goldenId, customerId, 'WORKDAY', 'GOLDEN_RECORD_CREATED', { golden_id: goldenId, legal_name: p.legal_name, country_code: p.country_code }, user);
    } else {
      // < 100% -> Finance validation screen
      status = 'PENDING_FINANCE';
    }

    const ins = await client.query(
      `INSERT INTO mdm.intake_request (source_system, source_id, payload, matched_rule, match_confidence, match_detail, candidate_customer_id, candidate_golden_id, status, resulting_customer_id, golden_id, decided_by, decided_at, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING *`,
      [p.source_system, p.source_id, JSON.stringify(p), result.rule, result.confidence, JSON.stringify({ evaluations: result.evaluations }),
        candidate?.id ?? null, candidate?.golden_id ?? null, status, customerId, goldenId,
        status === 'PENDING_FINANCE' ? null : 'cascade (automatic)', status === 'PENDING_FINANCE' ? null : new Date(), user]
    );
    return { status: 201, body: { ...ins.rows[0], candidate_name: candidate?.legal_name ?? null } };
  });
  res.status(out.status).json(out.body);
}));

// Finance decision on a < 100% match: LINK to the proposed Golden Record or CREATE a new one
router.post('/intake/:id/decision', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { decision } = req.body as { decision: 'LINK' | 'CREATE' };
  if (!['LINK', 'CREATE'].includes(decision)) { res.status(400).json({ error: 'decision must be LINK or CREATE' }); return; }
  if (!canApprove(user, 'FINANCE')) { res.status(403).json({ error: 'Only Finance can decide on a match below 100%' }); return; }

  const out = await inTransaction(user, async (client) => {
    const r = await client.query('SELECT * FROM mdm.intake_request WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!r.rows.length) return { status: 404, body: { error: 'Not found' } };
    const it = r.rows[0];
    if (it.status !== 'PENDING_FINANCE') return { status: 409, body: { error: `Already decided (${it.status})` } };
    const p = it.payload as Payload;
    let goldenId: string;
    if (decision === 'LINK') {
      goldenId = it.candidate_golden_id;
    } else {
      goldenId = (await client.query('SELECT mdm.fn_next_golden_id() AS g')).rows[0].g;
    }
    const cust = await insertSourceRecord(client, p, goldenId, user, decision === 'CREATE');
    await emit(client, goldenId, cust.id, p.source_system, 'GOLDEN_ID_RETURNED', { source_id: p.source_id, golden_id: goldenId, decision }, user);
    if (decision === 'CREATE') await emit(client, goldenId, cust.id, 'WORKDAY', 'GOLDEN_RECORD_CREATED', { golden_id: goldenId, legal_name: p.legal_name }, user);
    const upd = await client.query(
      `UPDATE mdm.intake_request SET status = $2, resulting_customer_id = $3, golden_id = $4, decided_by = $5, decided_at = NOW() WHERE id = $1 RETURNING *`,
      [it.id, decision === 'LINK' ? 'LINKED' : 'CREATED', cust.id, goldenId, user]
    );
    return { status: 200, body: upd.rows[0] };
  });
  res.status(out.status).json(out.body);
}));

// ------------------------------------------------------------------ change requests

router.get('/change-requests', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user);
  const params: unknown[] = [];
  let where = 'WHERE 1=1';
  if (req.query.status) { params.push(req.query.status); where += ` AND cr.status = $${params.length}`; }
  if (appUser.country_scope) { params.push(appUser.country_scope); where += ` AND c.country_code = ANY($${params.length})`; }
  const r = await pool.query(
    `SELECT cr.*, c.legal_name AS customer_name, c.country_code, rc.region
     FROM mdm.change_request cr JOIN mdm.customer c ON c.id = cr.customer_id
     LEFT JOIN mdm.ref_country rc ON rc.code = c.country_code
     ${where} ORDER BY (cr.status = 'PENDING') DESC, cr.requested_at DESC`, params
  );
  res.json(r.rows);
}));

router.get('/change-requests/fields', (_req, res) => {
  res.json(Object.entries(FIELD_ROUTING).map(([field, v]) => ({ field, ...v })));
});

function currentValue(row: Record<string, unknown>, field: string): string | null {
  if (field.startsWith('extended_attrs.')) {
    const v = (row.extended_attrs as Record<string, unknown> | null)?.[field.slice('extended_attrs.'.length)];
    return v == null ? null : String(v);
  }
  const v = row[field];
  return v == null ? null : String(v);
}

export interface ChangeInput { customer_id: string; field_name: string; new_value: string; source_system?: string; evidence?: object }

// Holds a change until the right team approves it (Salesforce edits, steward edits, Delpha findings)
export async function createChangeRequest(user: string, input: ChangeInput): Promise<{ status: number; body: unknown }> {
  const { customer_id, field_name, new_value, source_system, evidence } = input;
  const routing = FIELD_ROUTING[field_name];
  if (!routing) return { status: 400, body: { error: `Field ${field_name} is not governed` } };
  const c = await pool.query('SELECT * FROM mdm.customer WHERE id = $1 AND is_deleted = false', [customer_id]);
  if (!c.rows.length) return { status: 404, body: { error: 'Account not found' } };
  const cust = c.rows[0];
  const oldValue = currentValue(cust, field_name);
  if ((oldValue ?? '') === (new_value ?? '')) return { status: 400, body: { error: 'New value is identical to the current value' } };
  const open = await pool.query(`SELECT id FROM mdm.change_request WHERE customer_id = $1 AND field_name = $2 AND status = 'PENDING'`, [customer_id, field_name]);
  if (open.rows.length) return { status: 409, body: { error: `A change on ${routing.label} is already pending (#${open.rows[0].id})` } };
  const r = await pool.query(
    `INSERT INTO mdm.change_request (customer_id, golden_id, field_name, field_label, old_value, new_value, source_system, approver_role, requested_by, evidence)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
    [customer_id, cust.golden_id, field_name, routing.label, oldValue, new_value, source_system || cust.source_system, routing.approver, user,
      evidence ? JSON.stringify(evidence) : null]
  );
  return { status: 201, body: r.rows[0] };
}

// Simulates an update initiated in Salesforce: the change is held until the right team approves it
router.post('/change-requests', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { customer_id, field_name, new_value, source_system } = req.body as ChangeInput;
  const out = await createChangeRequest(user, { customer_id, field_name, new_value, source_system });
  res.status(out.status).json(out.body);
}));

router.post('/change-requests/:id/decision', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { decision, comment } = req.body as { decision: 'APPROVE' | 'REJECT'; comment?: string };
  if (!['APPROVE', 'REJECT'].includes(decision)) { res.status(400).json({ error: 'decision must be APPROVE or REJECT' }); return; }

  const out = await inTransaction(user, async (client) => {
    const r = await client.query('SELECT * FROM mdm.change_request WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!r.rows.length) return { status: 404, body: { error: 'Not found' } };
    const cr = r.rows[0];
    if (cr.status !== 'PENDING') return { status: 409, body: { error: `Already ${cr.status.toLowerCase()}` } };
    if (!canApprove(user, cr.approver_role)) return { status: 403, body: { error: `${cr.field_label} changes must be approved by ${cr.approver_role === 'FINANCE' ? 'Finance' : 'Sales'}` } };
    // Four-eyes principle: nobody approves or rejects their own request
    if (cr.requested_by === user) return { status: 403, body: { error: 'You cannot decide on your own change request (four-eyes principle)' } };

    const c = await client.query('SELECT * FROM mdm.customer WHERE id = $1 FOR UPDATE', [cr.customer_id]);
    const cust = c.rows[0];

    if (decision === 'APPROVE') {
      // Optimistic check: the record must still hold the value the request was based on
      if ((currentValue(cust, cr.field_name) ?? '') !== (cr.old_value ?? '')) {
        return { status: 409, body: { error: `${cr.field_label} changed since the request was raised — please re-submit` } };
      }
      if (cr.field_name.startsWith('extended_attrs.')) {
        const key = cr.field_name.slice('extended_attrs.'.length);
        await client.query(`UPDATE mdm.customer SET extended_attrs = jsonb_set(extended_attrs, $2, to_jsonb($3::text), true), updated_by = $4 WHERE id = $1`,
          [cr.customer_id, `{${key}}`, cr.new_value, user]);
      } else {
        // field_name comes from FIELD_ROUTING keys only (validated at creation)
        if (!FIELD_ROUTING[cr.field_name]) return { status: 400, body: { error: 'Ungoverned field' } };
        await client.query(`UPDATE mdm.customer SET ${cr.field_name} = $2, updated_by = $3 WHERE id = $1`, [cr.customer_id, cr.new_value, user]);
      }
      await emit(client, cr.golden_id, cr.customer_id, 'WORKDAY', 'CHANGE_PUBLISHED', { field: cr.field_label, old_value: cr.old_value, new_value: cr.new_value }, user);
    } else if (cr.source_system !== 'MDM_HUB' && cr.source_system !== 'DELPHA') {
      // Hub-initiated edits and Delpha findings were never applied anywhere, so there is nothing to restore downstream
      await emit(client, cr.golden_id, cr.customer_id, cr.source_system, 'CHANGE_REJECTED', { field: cr.field_label, rejected_value: cr.new_value, restored_value: cr.old_value, comment: comment ?? null }, user);
    }
    const upd = await client.query(
      `UPDATE mdm.change_request SET status = $2, decided_by = $3, decided_at = NOW(), decision_comment = $4 WHERE id = $1 RETURNING *`,
      [cr.id, decision === 'APPROVE' ? 'APPROVED' : 'REJECTED', user, comment ?? null]
    );
    return { status: 200, body: upd.rows[0] };
  });
  res.status(out.status).json(out.body);
}));

// ------------------------------------------------------------------ sync log & middleware API

router.get('/sync-events', asyncHandler(async (_req, res) => {
  const r = await pool.query(
    `SELECT s.*, c.legal_name AS customer_name FROM mdm.sync_event s LEFT JOIN mdm.customer c ON c.id = s.customer_id
     ORDER BY s.created_at DESC LIMIT 200`
  );
  res.json(r.rows);
}));

router.get('/regions', asyncHandler(async (req, res) => {
  const appUser = await getAppUser(req.headers['x-mdm-user'] as string);
  const params: unknown[] = [];
  let scope = '';
  if (appUser.country_scope) { params.push(appUser.country_scope); scope = 'AND c.country_code = ANY($1)'; }
  const r = await pool.query(
    `SELECT rc.region,
            COUNT(DISTINCT c.golden_id) FILTER (WHERE c.golden_id IS NOT NULL) AS golden_records,
            COUNT(*) AS source_records,
            ROUND(100.0 * COUNT(*) FILTER (WHERE c.duns_number IS NOT NULL) / NULLIF(COUNT(*), 0), 1) AS duns_pct,
            ROUND(100.0 * COUNT(*) FILTER (WHERE c.tax_id IS NOT NULL) / NULLIF(COUNT(*), 0), 1) AS vat_pct
     FROM mdm.customer c JOIN mdm.ref_country rc ON rc.code = c.country_code
     WHERE c.is_deleted = false AND c.lifecycle_stage <> 'ARCHIVED' ${scope}
     GROUP BY rc.region ORDER BY rc.region`, params
  );
  res.json(r.rows);
}));

// Read API for the integration middleware: one Golden Record with its source cross-references
router.get('/golden-records/:goldenId', asyncHandler(async (req, res) => {
  const r = await pool.query(
    `SELECT c.*, rc.region FROM mdm.customer c LEFT JOIN mdm.ref_country rc ON rc.code = c.country_code
     WHERE c.golden_id = $1 AND c.is_deleted = false ORDER BY c.dq_score DESC NULLS LAST`, [req.params.goldenId]
  );
  if (!r.rows.length) { res.status(404).json({ error: 'Golden Record not found' }); return; }
  const best = r.rows[0];
  res.json({
    golden_id: req.params.goldenId,
    legal_name: best.legal_name,
    duns_number: r.rows.map(x => x.duns_number).find(Boolean) ?? null,
    vat_number: r.rows.map(x => x.tax_id).find(Boolean) ?? null,
    registration_number: r.rows.map(x => x.siren).find(Boolean) ?? null,
    country_code: best.country_code,
    region: best.region,
    company_size: best.extended_attrs?.company_size ?? null,
    modified_by: best.updated_by,
    modified_at: best.updated_at,
    cross_references: r.rows.map(x => ({ source_system: x.source_system, source_id: x.source_id, workday_id: x.extended_attrs?.workday_id ?? null })),
  });
}));

export default router;
