import { Router } from 'express';
import { withUser } from '../db.js';
import { asyncHandler } from '../asyncHandler.js';
import { FIELD_ROUTING } from './axway.js';

const router = Router();

const EDITABLE_COLUMNS = new Set([
  'legal_name', 'trade_name', 'tax_id', 'duns_number', 'siren', 'siret', 'address_line1', 'address_line2', 'city',
  'state_province', 'postal_code', 'country_code', 'phone', 'email', 'website', 'customer_type', 'segment',
  'industry_code', 'parent_id', 'extended_attrs', 'lifecycle_stage', 'dq_score', 'completeness', 'golden_id',
]);

// Critical fields: even a data steward cannot change them directly from the hub (four-eyes principle).
// The edit becomes a change request routed to the owning team; contact data stays directly editable.
const HUB_GOVERNED = new Set(['legal_name', 'tax_id', 'duns_number', 'siren', 'address_line1', 'city', 'postal_code', 'segment', 'customer_type']);

router.get('/', asyncHandler(async (req, res) => {
  const { lifecycle_stage, customer_type, country_code, segment, search } = req.query;
  const user = req.headers['x-mdm-user'] as string;
  const result = await withUser(user, async (client, appUser) => {
    let sql = 'SELECT * FROM mdm.customer WHERE is_deleted = false';
    const params: unknown[] = [];
    let idx = 1;
    // RLS at app level: filter by country scope
    if (appUser.country_scope) { sql += ` AND country_code = ANY($${idx++})`; params.push(appUser.country_scope); }
    if (lifecycle_stage) { sql += ` AND lifecycle_stage = $${idx++}`; params.push(lifecycle_stage); }
    if (customer_type) { sql += ` AND customer_type = $${idx++}`; params.push(customer_type); }
    if (country_code) { sql += ` AND country_code = $${idx++}`; params.push(country_code); }
    if (segment) { sql += ` AND segment = $${idx++}`; params.push(segment); }
    if (search) { sql += ` AND (legal_name ILIKE $${idx} OR trade_name ILIKE $${idx})`; params.push(`%${search}%`); idx++; }
    sql += ' ORDER BY updated_at DESC';
    return client.query(sql, params);
  });
  res.json(result.rows);
}));

router.get('/search', asyncHandler(async (req, res) => {
  const q = req.query.q as string;
  if (!q || q.length < 2) { res.json([]); return; }
  const user = req.headers['x-mdm-user'] as string;
  const result = await withUser(user, async (client, appUser) => {
    let sql = `SELECT * FROM mdm.customer WHERE is_deleted = false AND (legal_name % $1 OR trade_name % $1)`;
    const params: unknown[] = [q];
    if (appUser.country_scope) { sql += ` AND country_code = ANY($2)`; params.push(appUser.country_scope); }
    sql += ` ORDER BY similarity(legal_name, $1) DESC LIMIT 20`;
    return client.query(sql, params);
  });
  res.json(result.rows);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const result = await withUser(user, async (client, appUser) => {
    let sql = 'SELECT * FROM mdm.customer WHERE id = $1';
    const params: unknown[] = [req.params.id];
    if (appUser.country_scope) { sql += ` AND country_code = ANY($2)`; params.push(appUser.country_scope); }
    return client.query(sql, params);
  });
  if (result.rows.length === 0) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(result.rows[0]);
}));

router.post('/', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { legal_name, trade_name, tax_id, duns_number, siren, siret, address_line1, address_line2, city, state_province, postal_code, country_code, phone, email, website, customer_type, segment, industry_code, source_system, source_id, parent_id, extended_attrs } = req.body;
  const result = await withUser(user, async (client) => {
    const r = await client.query(
      `INSERT INTO mdm.customer (legal_name, trade_name, tax_id, duns_number, siren, siret, address_line1, address_line2, city, state_province, postal_code, country_code, phone, email, website, customer_type, segment, industry_code, source_system, source_id, parent_id, extended_attrs, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$23) RETURNING *`,
      [legal_name, trade_name, tax_id, duns_number, siren, siret, address_line1, address_line2, city, state_province, postal_code, country_code, phone, email, website, customer_type, segment, industry_code, source_system, source_id, parent_id, extended_attrs || {}, user]
    );
    const newCust = r.rows[0];
    await client.query(
      `INSERT INTO mdm.workflow_instance (entity_type, entity_id, workflow_type, current_stage, assigned_to, priority, created_by)
       VALUES ('CUSTOMER', $1, 'ONBOARDING', 'DRAFT', $2, 'MEDIUM', $2)`,
      [newCust.id, user]
    );
    return r;
  });
  res.status(201).json(result.rows[0]);
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const fields = req.body;
  // Column names are interpolated into SQL: only accept plain identifiers that are editable columns
  const allKeys = Object.keys(fields).filter(k => k !== 'id' && EDITABLE_COLUMNS.has(k));
  if (allKeys.length === 0) { res.status(400).json({ error: 'No fields to update' }); return; }
  const out = await withUser(user, async (client) => {
    const cur = await client.query('SELECT * FROM mdm.customer WHERE id = $1 AND is_deleted = false FOR UPDATE', [req.params.id]);
    if (!cur.rows.length) return null;
    const cust = cur.rows[0];
    const pending_changes: { field: string; label: string; approver: string; status: 'CREATED' | 'ALREADY_PENDING' }[] = [];
    const direct: string[] = [];
    for (const k of allKeys) {
      if (!HUB_GOVERNED.has(k)) { direct.push(k); continue; }
      const oldValue = cust[k] == null ? '' : String(cust[k]);
      const newValue = fields[k] == null ? '' : String(fields[k]);
      if (oldValue === newValue) continue;
      const routing = FIELD_ROUTING[k];
      const open = await client.query(`SELECT id FROM mdm.change_request WHERE customer_id = $1 AND field_name = $2 AND status = 'PENDING'`, [cust.id, k]);
      if (open.rows.length) { pending_changes.push({ field: k, label: routing.label, approver: routing.approver, status: 'ALREADY_PENDING' }); continue; }
      await client.query(
        `INSERT INTO mdm.change_request (customer_id, golden_id, field_name, field_label, old_value, new_value, source_system, approver_role, requested_by)
         VALUES ($1,$2,$3,$4,$5,$6,'MDM_HUB',$7,$8)`,
        [cust.id, cust.golden_id, k, routing.label, cust[k] ?? null, newValue, routing.approver, user]
      );
      pending_changes.push({ field: k, label: routing.label, approver: routing.approver, status: 'CREATED' });
    }
    let row = cust;
    if (direct.length) {
      const setClauses = direct.map((k, i) => `${k} = $${i + 2}`);
      setClauses.push(`updated_by = $${direct.length + 2}`);
      const r = await client.query(`UPDATE mdm.customer SET ${setClauses.join(', ')} WHERE id = $1 RETURNING *`,
        [cust.id, ...direct.map(k => fields[k]), user]);
      row = r.rows[0];
    }
    return { ...row, pending_changes };
  });
  if (!out) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(out);
}));

router.put('/:id/stage', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { stage } = req.body;
  const result = await withUser(user, async (client) => {
    return client.query(
      `UPDATE mdm.customer SET lifecycle_stage = $2, updated_by = $3 WHERE id = $1 RETURNING *`,
      [req.params.id, stage, user]
    );
  });
  if (result.rows.length === 0) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(result.rows[0]);
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  await withUser(user, async (client) => {
    return client.query('UPDATE mdm.customer SET is_deleted = true, updated_by = $2 WHERE id = $1', [req.params.id, user]);
  });
  res.json({ deleted: true });
}));

export default router;
