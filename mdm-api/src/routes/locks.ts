import { Router } from 'express';
import pool, { getAppUser } from '../db.js';
import { asyncHandler } from '../asyncHandler.js';
import { SKIP_FIELDS } from '../survivorship.js';

// Validated ("locked") field values: a steward vouches for a value, and merges keep it
// unless a reviewer explicitly picks the other record's value.
const router = Router();

const TABLES: Record<string, string> = { CUSTOMER: 'mdm.customer', PRODUCT: 'mdm.product' };

async function ready(): Promise<boolean> {
  return (await pool.query(`SELECT to_regclass('mdm.field_lock') AS t`)).rows[0].t != null;
}

// GET /api/locks?entity_type=CUSTOMER&ids=uuid,uuid
router.get('/', asyncHandler(async (req, res) => {
  const entityType = String(req.query.entity_type || '').toUpperCase();
  const ids = String(req.query.ids || '').split(',').filter(Boolean);
  if (!TABLES[entityType] || ids.length === 0 || !(await ready())) { res.json([]); return; }
  const r = await pool.query(
    'SELECT entity_id, field, value, locked_by, locked_at FROM mdm.field_lock WHERE entity_type = $1 AND entity_id = ANY($2::uuid[])',
    [entityType, ids]);
  res.json(r.rows);
}));

// PUT /api/locks  { entity_type, entity_id, field, locked }
router.put('/', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  if ((await getAppUser(user || '')).role === 'VIEWER') { res.status(403).json({ error: 'Read-only role' }); return; }
  if (!(await ready())) { res.status(503).json({ error: 'Field locks not installed (postgres/009_merge_lineage_locks.sql)' }); return; }
  const { entity_type, entity_id, field, locked } = req.body as { entity_type: string; entity_id: string; field: string; locked: boolean };
  const table = TABLES[String(entity_type).toUpperCase()];
  if (!table || !entity_id || !/^[a-z_][a-z0-9_]*$/.test(field || '') || SKIP_FIELDS.has(field)) { res.status(400).json({ error: 'Invalid lock request' }); return; }

  if (!locked) {
    await pool.query('DELETE FROM mdm.field_lock WHERE entity_type = $1 AND entity_id = $2 AND field = $3', [entity_type.toUpperCase(), entity_id, field]);
    res.json({ locked: false });
    return;
  }
  const col = await pool.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'mdm' AND table_name = $1 AND column_name = $2`,
    [table.split('.')[1], field]);
  if (col.rows.length === 0) { res.status(400).json({ error: `Unknown field ${field}` }); return; }
  const cur = await pool.query(`SELECT "${field}"::text AS v FROM ${table} WHERE id = $1`, [entity_id]);
  if (cur.rows.length === 0) { res.status(404).json({ error: 'Record not found' }); return; }
  if (cur.rows[0].v == null || cur.rows[0].v === '') { res.status(400).json({ error: 'Cannot lock an empty value' }); return; }
  const r = await pool.query(
    `INSERT INTO mdm.field_lock (entity_type, entity_id, field, value, locked_by) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (entity_type, entity_id, field) DO UPDATE SET value = EXCLUDED.value, locked_by = EXCLUDED.locked_by, locked_at = NOW()
     RETURNING entity_id, field, value, locked_by, locked_at`,
    [entity_type.toUpperCase(), entity_id, field, cur.rows[0].v, user]);
  res.json({ locked: true, ...r.rows[0] });
}));

export default router;
