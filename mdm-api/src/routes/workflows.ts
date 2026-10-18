import { Router } from 'express';
import pool, { withUser } from '../db.js';
import { asyncHandler } from '../asyncHandler.js';

const router = Router();

router.get('/', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const result = await withUser(user, async (client, appUser) => {
    let sql = `
      SELECT w.*, 
        CASE w.entity_type 
          WHEN 'CUSTOMER' THEN (SELECT legal_name FROM mdm.customer WHERE id = w.entity_id)
          WHEN 'PRODUCT' THEN (SELECT name FROM mdm.product WHERE id = w.entity_id)
        END AS entity_name
      FROM mdm.workflow_instance w
      WHERE w.completed_at IS NULL`;
    const params: unknown[] = [];
    if (appUser.country_scope) {
      sql += `
        AND (
          w.entity_type != 'CUSTOMER'
          OR w.entity_id IN (SELECT id FROM mdm.customer WHERE country_code = ANY($1))
        )`;
      params.push(appUser.country_scope);
    }
    sql += `
      ORDER BY 
        CASE w.priority WHEN 'HIGH' THEN 1 WHEN 'MEDIUM' THEN 2 ELSE 3 END,
        w.created_at`;
    return client.query(sql, params);
  });
  res.json(result.rows);
}));

router.post('/', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string || 'system';
  const { entity_type, entity_id, workflow_type, priority, assigned_to } = req.body;
  if (!entity_type || !entity_id || !workflow_type) {
    res.status(400).json({ error: 'Missing required fields: entity_type, entity_id, workflow_type' });
    return;
  }
  // Check no open workflow of same type exists for this entity
  const existing = await pool.query(
    'SELECT id FROM mdm.workflow_instance WHERE entity_id = $1 AND entity_type = $2 AND workflow_type = $3 AND completed_at IS NULL',
    [entity_id, entity_type, workflow_type]
  );
  if (existing.rows.length > 0) {
    res.status(409).json({ error: `An open ${workflow_type} workflow already exists for this entity` });
    return;
  }
  const result = await pool.query(
    `INSERT INTO mdm.workflow_instance (entity_type, entity_id, workflow_type, current_stage, priority, assigned_to, created_by)
     VALUES ($1, $2, $3, 'DRAFT', $4, $5, $6) RETURNING *`,
    [entity_type, entity_id, workflow_type, priority || 'MEDIUM', assigned_to || user, user]
  );
  res.status(201).json(result.rows[0]);
}));

router.post('/:id/advance', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { action, comment } = req.body;
  const wf = await pool.query('SELECT * FROM mdm.workflow_instance WHERE id = $1', [req.params.id]);
  if (wf.rows.length === 0) { res.status(404).json({ error: 'Not found' }); return; }

  const current = wf.rows[0];

  // Determine next stage based on action direction
  // APPROVE = pick the forward transition (not back to DRAFT)
  // REJECT  = pick the backward transition (back to DRAFT or previous)
  let nextStage: string;
  if (action === 'REJECT') {
    // Reject always goes to DRAFT
    nextStage = 'DRAFT';
  } else if (current.workflow_type === 'DEACTIVATION') {
    // Deactivation has a short path: DRAFT → REVIEW → ARCHIVED/DISCONTINUED
    const terminal = current.entity_type === 'PRODUCT' ? 'DISCONTINUED' : 'ARCHIVED';
    const deactStages = ['DRAFT', 'REVIEW', terminal];
    const curIdx = deactStages.indexOf(current.current_stage);
    nextStage = curIdx >= 0 && curIdx < deactStages.length - 1 ? deactStages[curIdx + 1] : terminal;
  } else {
    // APPROVE: find forward transition (exclude going back to DRAFT or previous stages)
    const transitions = await pool.query(
      'SELECT to_stage_code FROM mdm.ref_lifecycle_transition WHERE entity_type = $1 AND from_stage_code = $2 ORDER BY to_stage_code',
      [current.entity_type, current.current_stage]
    );
    // Filter out backward transitions (DRAFT is always backward from REVIEW)
    const forward = transitions.rows.filter((t: { to_stage_code: string }) => t.to_stage_code !== 'DRAFT' && t.to_stage_code !== current.current_stage);
    nextStage = forward.length > 0 ? forward[0].to_stage_code : (transitions.rows[0]?.to_stage_code || current.current_stage);
  }

  const isTerminal = await pool.query(
    'SELECT is_terminal FROM mdm.ref_lifecycle_stage WHERE entity_type = $1 AND stage_code = $2',
    [current.entity_type, nextStage]
  );
  // ONBOARDING completes at ACTIVE (customers) or PUBLISHED (products); ENRICHMENT at REVIEW; MERGE at ACTIVE
  const targetStages: Record<string, string[]> = {
    ONBOARDING: ['ACTIVE', 'PUBLISHED'],
    ENRICHMENT: ['REVIEW', 'APPROVED'],
    MERGE: ['ACTIVE'],
    DEACTIVATION: ['ARCHIVED', 'DISCONTINUED', 'SUSPENDED'],
  };
  const targets = targetStages[current.workflow_type] || [];
  const terminal = isTerminal.rows[0]?.is_terminal || targets.includes(nextStage);
  const entityTable = current.entity_type === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';

  // One connection, one transaction: if the record's quality gate refuses the new stage,
  // the workflow step is rolled back too.
  await withUser(user, async (client) => {
    await client.query('BEGIN');
    try {
      await client.query(
        `UPDATE ${entityTable} SET lifecycle_stage = $2, updated_by = $3 WHERE id = $1`,
        [current.entity_id, nextStage, user]
      );
      await client.query(
        'INSERT INTO mdm.workflow_step_log (workflow_id, from_stage, to_stage, action, performed_by, comment) VALUES ($1, $2, $3, $4, $5, $6)',
        [req.params.id, current.current_stage, nextStage, action, user, comment]
      );
      await client.query(
        `UPDATE mdm.workflow_instance SET current_stage = $2, updated_at = NOW()${terminal ? ', completed_at = NOW()' : ''} WHERE id = $1`,
        [req.params.id, nextStage]
      );
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    }
  });

  res.json({ advanced: true, from_stage: current.current_stage, new_stage: nextStage, terminal });
}));

export default router;
