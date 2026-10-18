import { Router } from 'express';
import pool, { getAppUser } from '../db.js';
import { asyncHandler } from '../asyncHandler.js';

const router = Router();

// GET /api/golden — list all golden records with cross-references
router.get('/', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  const hasScope = appUser.country_scope && appUser.country_scope.length > 0;

  const params: unknown[] = [];
  const custFilter = hasScope
    ? (params.push(appUser.country_scope), ` AND country_code = ANY($${params.length})`)
    : '';

  const result = await pool.query(`
    WITH golden_customers AS (
      SELECT golden_id, 'CUSTOMER' AS entity_type,
             jsonb_agg(jsonb_build_object(
               'id', id, 'source_system', source_system, 'source_id', source_id,
               'name', legal_name, 'is_deleted', is_deleted, 'dq_score', dq_score,
               'lifecycle_stage', lifecycle_stage, 'country_code', country_code
             ) ORDER BY is_deleted, updated_at DESC) AS sources,
             MAX(CASE WHEN NOT is_deleted THEN legal_name END) AS golden_name,
             MAX(CASE WHEN NOT is_deleted THEN dq_score END) AS dq_score,
             MAX(CASE WHEN NOT is_deleted THEN lifecycle_stage END) AS lifecycle_stage,
             COUNT(*) FILTER (WHERE NOT is_deleted) AS active_count,
             COUNT(*) FILTER (WHERE is_deleted) AS merged_count
      FROM mdm.customer WHERE golden_id IS NOT NULL${custFilter}
      GROUP BY golden_id
    ),
    golden_products AS (
      SELECT golden_id, 'PRODUCT' AS entity_type,
             jsonb_agg(jsonb_build_object(
               'id', id, 'source_system', source_system, 'source_id', source_id,
               'name', name, 'is_deleted', is_deleted, 'dq_score', dq_score,
               'lifecycle_stage', lifecycle_stage, 'sku', sku
             ) ORDER BY is_deleted, updated_at DESC) AS sources,
             MAX(CASE WHEN NOT is_deleted THEN name END) AS golden_name,
             MAX(CASE WHEN NOT is_deleted THEN dq_score END) AS dq_score,
             MAX(CASE WHEN NOT is_deleted THEN lifecycle_stage END) AS lifecycle_stage,
             COUNT(*) FILTER (WHERE NOT is_deleted) AS active_count,
             COUNT(*) FILTER (WHERE is_deleted) AS merged_count
      FROM mdm.product WHERE golden_id IS NOT NULL
      GROUP BY golden_id
    )
    SELECT * FROM golden_customers
    UNION ALL
    SELECT * FROM golden_products
    ORDER BY golden_id
  `, params);
  res.json(result.rows);
}));

// GET /api/golden/:id — full golden record detail with cross-refs, merge history, and lineage
router.get('/:id', asyncHandler(async (req, res) => {
  const goldenId = req.params.id;
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  const hasScope = appUser.country_scope && appUser.country_scope.length > 0;

  // Find which entity type this golden_id belongs to
  let entityType: string | null = null;
  const custCheck = hasScope
    ? await pool.query('SELECT 1 FROM mdm.customer WHERE golden_id = $1 AND country_code = ANY($2) LIMIT 1', [goldenId, appUser.country_scope])
    : await pool.query('SELECT 1 FROM mdm.customer WHERE golden_id = $1 LIMIT 1', [goldenId]);
  if (custCheck.rows.length) entityType = 'CUSTOMER';
  else {
    const prodCheck = await pool.query('SELECT 1 FROM mdm.product WHERE golden_id = $1 LIMIT 1', [goldenId]);
    if (prodCheck.rows.length) entityType = 'PRODUCT';
  }
  if (!entityType) { res.status(404).json({ error: 'Golden ID not found' }); return; }

  const table = entityType === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';

  // Get all records tied to this golden_id (survivor + merged)
  const records = await pool.query(`SELECT * FROM ${table} WHERE golden_id = $1 ORDER BY is_deleted, updated_at DESC`, [goldenId]);
  const survivor = records.rows.find((r: { is_deleted: boolean }) => !r.is_deleted);
  const merged = records.rows.filter((r: { is_deleted: boolean }) => r.is_deleted);

  // Cross-reference table
  const xrefs = records.rows.map((r: { id: string; source_system: string; source_id: string; is_deleted: boolean }) => ({
    id: r.id,
    source_system: r.source_system,
    source_id: r.source_id,
    is_survivor: !r.is_deleted,
  }));

  // Merge history
  const mergeHistory = await pool.query(
    `SELECT mh.*, 
            CASE WHEN $2 = 'CUSTOMER' THEN s.legal_name ELSE sp.name END AS survivor_name,
            CASE WHEN $2 = 'CUSTOMER' THEN m.legal_name ELSE mp.name END AS merged_name
     FROM mdm.merge_history mh
     LEFT JOIN mdm.customer s ON mh.survivor_id = s.id AND $2 = 'CUSTOMER'
     LEFT JOIN mdm.customer m ON mh.merged_id = m.id AND $2 = 'CUSTOMER'
     LEFT JOIN mdm.product sp ON mh.survivor_id = sp.id AND $2 = 'PRODUCT'
     LEFT JOIN mdm.product mp ON mh.merged_id = mp.id AND $2 = 'PRODUCT'
     WHERE (mh.survivor_id = ANY($1) OR mh.merged_id = ANY($1))
     ORDER BY mh.merged_at DESC`,
    [records.rows.map((r: { id: string }) => r.id), entityType]
  );

  // Audit trail for all related records
  const auditTrail = await pool.query(
    `SELECT * FROM mdm.audit_log WHERE entity_id = ANY($1) ORDER BY performed_at DESC LIMIT 50`,
    [records.rows.map((r: { id: string }) => r.id)]
  );

  res.json({
    golden_id: goldenId,
    entity_type: entityType,
    survivor,
    merged,
    xrefs,
    merge_history: mergeHistory.rows,
    audit_trail: auditTrail.rows,
  });
}));

// POST /api/golden/bulk-stage — bulk lifecycle change
router.post('/bulk-stage', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  if (appUser.role === 'VIEWER') { res.status(403).json({ error: 'Insufficient permissions' }); return; }
  const { entity_type, ids, stage } = req.body;
  if (!entity_type || !ids?.length || !stage) {
    res.status(400).json({ error: 'entity_type, ids, and stage are required' });
    return;
  }
  const table = entity_type === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';
  const result = await pool.query(
    `UPDATE ${table} SET lifecycle_stage = $1, updated_by = $2 WHERE id = ANY($3) AND is_deleted = false RETURNING id`,
    [stage, user, ids]
  );
  res.json({ updated: result.rowCount });
}));

// POST /api/golden/bulk-update — bulk field update
router.post('/bulk-update', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  if (appUser.role === 'VIEWER') { res.status(403).json({ error: 'Insufficient permissions' }); return; }
  const { entity_type, ids, fields } = req.body;
  if (!entity_type || !ids?.length || !fields || Object.keys(fields).length === 0) {
    res.status(400).json({ error: 'entity_type, ids, and fields are required' });
    return;
  }
  const table = entity_type === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';
  const allowedFields = entity_type === 'CUSTOMER'
    ? ['lifecycle_stage', 'customer_type', 'segment', 'country_code']
    : ['lifecycle_stage', 'brand', 'product_type', 'esg_rating'];

  const setClauses: string[] = [];
  const params: unknown[] = [user, ids];
  let idx = 3;
  for (const [key, val] of Object.entries(fields)) {
    if (!allowedFields.includes(key)) continue;
    setClauses.push(`${key} = $${idx}`);
    params.push(val);
    idx++;
  }
  if (setClauses.length === 0) { res.status(400).json({ error: 'No valid fields to update' }); return; }

  setClauses.push('updated_by = $1');
  const result = await pool.query(
    `UPDATE ${table} SET ${setClauses.join(', ')} WHERE id = ANY($2) AND is_deleted = false RETURNING id`,
    params
  );
  res.json({ updated: result.rowCount });
}));

// POST /api/golden/init — backfill golden_ids and create auto-assign trigger (admin only)
router.post('/init', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  if (appUser.role !== 'ADMIN') { res.status(403).json({ error: 'Admin access required' }); return; }
  // Backfill customers — use last 12 hex chars of UUID for uniqueness
  const custResult = await pool.query(`
    UPDATE mdm.customer SET golden_id = mdm.fn_next_golden_id()
    WHERE golden_id IS NULL AND is_deleted = false AND lifecycle_stage = 'ACTIVE'
  `);
  // Backfill products
  const prodResult = await pool.query(`
    UPDATE mdm.product SET golden_id = 'GP-' || LPAD(EXTRACT(EPOCH FROM created_at)::BIGINT::TEXT, 10, '0') || '-' || RIGHT(REPLACE(id::TEXT, '-', ''), 12)
    WHERE golden_id IS NULL AND is_deleted = false
  `);

  // Create trigger function for auto-assign on INSERT
  await pool.query(`
    CREATE OR REPLACE FUNCTION mdm.fn_assign_golden_id()
    RETURNS TRIGGER AS $$
    BEGIN
      IF NEW.golden_id IS NULL THEN
        NEW.golden_id := CASE TG_ARGV[0]
          WHEN 'CUSTOMER' THEN 'GC-'
          WHEN 'PRODUCT' THEN 'GP-'
          ELSE 'G-'
        END || LPAD(EXTRACT(EPOCH FROM NOW())::BIGINT::TEXT, 10, '0') || '-' || RIGHT(REPLACE(NEW.id::TEXT, '-', ''), 12);
      END IF;
      RETURN NEW;
    END;
    $$ LANGUAGE plpgsql;
  `);

  // Attach to both tables (drop first to be idempotent)
  // Customer Golden IDs are assigned by the intake cascade / Finance decision, never on raw insert
  await pool.query(`DROP TRIGGER IF EXISTS trg_customer_golden_id ON mdm.customer`);
  await pool.query(`DROP TRIGGER IF EXISTS trg_product_golden_id ON mdm.product`);
  await pool.query(`CREATE TRIGGER trg_product_golden_id BEFORE INSERT ON mdm.product FOR EACH ROW EXECUTE FUNCTION mdm.fn_assign_golden_id('PRODUCT')`);

  res.json({
    backfilled_customers: custResult.rowCount,
    backfilled_products: prodResult.rowCount,
    triggers_created: true,
  });
}));

export default router;
