import { Router } from 'express';
import pool, { getAppUser } from '../db.js';
import { asyncHandler } from '../asyncHandler.js';

const router = Router();

// List all rules (with latest results, scoped by country)
router.get('/rules', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  const hasScope = appUser.country_scope && appUser.country_scope.length > 0;

  const scopeJoin = hasScope
    ? `LEFT JOIN mdm.dq_result dr ON dr.rule_id = r.id
         AND (r.entity_type != 'CUSTOMER' OR dr.entity_id IN (SELECT id FROM mdm.customer WHERE country_code = ANY($1)))`
    : `LEFT JOIN mdm.dq_result dr ON dr.rule_id = r.id`;
  const params = hasScope ? [appUser.country_scope] : [];

  const result = await pool.query(`
    SELECT r.*,
      COUNT(dr.id)::int AS total,
      COUNT(*) FILTER (WHERE dr.passed = true)::int AS passed,
      COUNT(*) FILTER (WHERE dr.passed = false)::int AS failed
    FROM mdm.dq_rule r
    ${scopeJoin}
    GROUP BY r.id
    ORDER BY r.entity_type, r.rule_code
  `, params);
  res.json(result.rows);
}));

// Create a new rule (editors/admins only)
router.post('/rules', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  if (appUser.role === 'VIEWER') { res.status(403).json({ error: 'Insufficient permissions' }); return; }
  const { entity_type, rule_code, rule_name, rule_type, severity, sql_expression, category } = req.body;
  if (!entity_type || !rule_code || !rule_name || !rule_type || !sql_expression) {
    res.status(400).json({ error: 'Missing required fields: entity_type, rule_code, rule_name, rule_type, sql_expression' });
    return;
  }
  const result = await pool.query(
    `INSERT INTO mdm.dq_rule (entity_type, rule_code, rule_name, rule_type, severity, sql_expression, category)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [entity_type, rule_code, rule_name, rule_type, severity || 'WARNING', sql_expression, category || null]
  );
  res.status(201).json(result.rows[0]);
}));

// Update a rule (editors/admins only)
router.put('/rules/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  if (appUser.role === 'VIEWER') { res.status(403).json({ error: 'Insufficient permissions' }); return; }
  const fields = req.body;
  const keys = Object.keys(fields).filter(k => ['rule_name', 'rule_type', 'severity', 'sql_expression', 'category', 'is_active'].includes(k));
  if (keys.length === 0) { res.status(400).json({ error: 'No valid fields to update' }); return; }
  const setClauses = keys.map((k, i) => `${k} = $${i + 2}`);
  const result = await pool.query(
    `UPDATE mdm.dq_rule SET ${setClauses.join(', ')} WHERE id = $1 RETURNING *`,
    [req.params.id, ...keys.map(k => fields[k])]
  );
  if (result.rows.length === 0) { res.status(404).json({ error: 'Rule not found' }); return; }
  res.json(result.rows[0]);
}));

// Delete a rule (editors/admins only)
router.delete('/rules/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  if (appUser.role === 'VIEWER') { res.status(403).json({ error: 'Insufficient permissions' }); return; }
  await pool.query('DELETE FROM mdm.dq_result WHERE rule_id = $1', [req.params.id]);
  const result = await pool.query('DELETE FROM mdm.dq_rule WHERE id = $1 RETURNING id', [req.params.id]);
  if (result.rows.length === 0) { res.status(404).json({ error: 'Rule not found' }); return; }
  res.json({ deleted: true });
}));

router.get('/summary', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  const hasScope = appUser.country_scope && appUser.country_scope.length > 0;

  const scopeJoin = hasScope
    ? `LEFT JOIN mdm.dq_result dr ON dr.rule_id = r.id
         AND (r.entity_type != 'CUSTOMER' OR dr.entity_id IN (SELECT id FROM mdm.customer WHERE country_code = ANY($1)))`
    : `LEFT JOIN mdm.dq_result dr ON dr.rule_id = r.id`;
  const params = hasScope ? [appUser.country_scope] : [];

  const result = await pool.query(`
    SELECT r.rule_code, r.rule_name, r.rule_type, r.severity,
      COUNT(dr.id)::int AS total,
      COUNT(*) FILTER (WHERE dr.passed = true)::int AS passed,
      COUNT(*) FILTER (WHERE dr.passed = false)::int AS failed,
      CASE WHEN COUNT(dr.id) > 0
        THEN ROUND(100.0 * COUNT(*) FILTER (WHERE dr.passed) / COUNT(dr.id), 2)::float
        ELSE 0
      END AS pass_rate
    FROM mdm.dq_rule r
    ${scopeJoin}
    WHERE r.is_active = true
    GROUP BY r.id, r.rule_code, r.rule_name, r.rule_type, r.severity
    ORDER BY r.rule_code
  `, params);
  res.json(result.rows);
}));

// Customer scores are computed by the trg_customer_quality trigger (postgres/007_dq_single_score.sql):
// completeness = % of 12 key fields filled; dq_score = weighted % of rules passed (ERROR x3, WARNING x1).
// A no-op update fires it for every customer.
async function recomputeCustomers() {
  const r = await pool.query('UPDATE mdm.customer SET last_dq_check = NOW() WHERE is_deleted = false');
  const rules = await pool.query("SELECT COUNT(*)::int AS n FROM mdm.dq_rule WHERE entity_type = 'CUSTOMER' AND is_active = true");
  return { rules_evaluated: rules.rows[0].n, entities_checked: r.rowCount ?? 0, results_written: (r.rowCount ?? 0) * rules.rows[0].n };
}

// Rule-by-rule outcome for one record (shown under the scores in the record panel)
router.get('/entity/:entity_type/:id', asyncHandler(async (req, res) => {
  const r = await pool.query(
    `SELECT r.rule_code, r.rule_name, r.rule_type, r.severity, dr.passed
     FROM mdm.dq_result dr JOIN mdm.dq_rule r ON r.id = dr.rule_id
     WHERE dr.entity_type = $1 AND dr.entity_id = $2
     ORDER BY dr.passed, (r.severity = 'ERROR') DESC, r.rule_code`,
    [req.params.entity_type.toUpperCase(), req.params.id]
  );
  res.json(r.rows);
}));

router.post('/run/:entity_type', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  if (appUser.role === 'VIEWER') { res.status(403).json({ error: 'Insufficient permissions' }); return; }
  const entityType = req.params.entity_type.toUpperCase();
  const table = entityType === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';

  if (entityType === 'CUSTOMER') {
    res.json({ status: 'complete', entity_type: entityType, ...(await recomputeCustomers()) });
    return;
  }
  // Get all active rules for this entity type
  const rulesResult = await pool.query(
    'SELECT id, rule_code, sql_expression FROM mdm.dq_rule WHERE entity_type = $1 AND is_active = true ORDER BY rule_code',
    [entityType]
  );
  const rules = rulesResult.rows;
  if (rules.length === 0) {
    res.json({ status: 'no_rules', entity_type: entityType, evaluated: 0 });
    return;
  }

  // Get all entities
  const entitiesResult = await pool.query(`SELECT id FROM ${table} WHERE is_deleted = false`);
  const entities = entitiesResult.rows;

  // Clear old results for this entity type
  await pool.query(
    'DELETE FROM mdm.dq_result WHERE entity_type = $1',
    [entityType]
  );

  // Evaluate each rule against each entity using the stored SQL expression
  let totalInserted = 0;
  for (const rule of rules) {
    // Build a query that evaluates the expression for all entities at once
    // Returns entity id and whether the expression is true (passed)
    const evalSql = `
      SELECT id AS entity_id, 
        CASE WHEN (${rule.sql_expression}) THEN true ELSE false END AS passed
      FROM ${table}
      WHERE is_deleted = false
    `;

    const evalResult = await pool.query(evalSql);

    // Batch insert results
    if (evalResult.rows.length > 0) {
      const values = evalResult.rows.map(
        (r: { entity_id: string; passed: boolean }, i: number) =>
          `($1, $2, $${i * 2 + 3}, $${i * 2 + 4})`
      ).join(', ');
      const params: unknown[] = [rule.id, entityType];
      for (const r of evalResult.rows) {
        params.push(r.entity_id, r.passed);
      }

      // Insert one at a time for simplicity and safety
      for (const r of evalResult.rows) {
        await pool.query(
          'INSERT INTO mdm.dq_result (rule_id, entity_type, entity_id, passed, evaluated_at) VALUES ($1, $2, $3, $4, NOW())',
          [rule.id, entityType, r.entity_id, r.passed]
        );
        totalInserted++;
      }
    }
  }

  // Now recompute dq_score and completeness per entity
  // dq_score = % of ERROR-severity rules passed
  // completeness = % of all rules passed
  const scoreQuery = `
    UPDATE ${table} t SET
      dq_score = sub.dq_score,
      completeness = sub.completeness,
      last_dq_check = NOW()
    FROM (
      SELECT 
        dr.entity_id,
        ROUND(100.0 * COUNT(*) FILTER (WHERE dr.passed AND r.severity = 'ERROR') 
          / NULLIF(COUNT(*) FILTER (WHERE r.severity = 'ERROR'), 0), 2) AS dq_score,
        ROUND(100.0 * COUNT(*) FILTER (WHERE dr.passed) / NULLIF(COUNT(*), 0), 2) AS completeness
      FROM mdm.dq_result dr
      JOIN mdm.dq_rule r ON r.id = dr.rule_id
      WHERE dr.entity_type = $1
      GROUP BY dr.entity_id
    ) sub
    WHERE t.id = sub.entity_id
  `;
  await pool.query(scoreQuery, [entityType]);

  res.json({
    status: 'complete',
    entity_type: entityType,
    rules_evaluated: rules.length,
    entities_checked: entities.length,
    results_written: totalInserted,
  });
}));

// Run DQ for ALL entity types (editors/admins only)
router.post('/run', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  if (appUser.role === 'VIEWER') { res.status(403).json({ error: 'Insufficient permissions' }); return; }
  const results = [];
  for (const entityType of ['CUSTOMER', 'PRODUCT']) {
    const table = entityType === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';
    if (entityType === 'CUSTOMER') {
      const r = await recomputeCustomers();
      results.push({ entity_type: entityType, rules: r.rules_evaluated, results: r.results_written });
      continue;
    }

    const rulesResult = await pool.query(
      'SELECT id, rule_code, sql_expression FROM mdm.dq_rule WHERE entity_type = $1 AND is_active = true',
      [entityType]
    );

    await pool.query('DELETE FROM mdm.dq_result WHERE entity_type = $1', [entityType]);

    let count = 0;
    for (const rule of rulesResult.rows) {
      const evalResult = await pool.query(
        `SELECT id AS entity_id, CASE WHEN (${rule.sql_expression}) THEN true ELSE false END AS passed FROM ${table} WHERE is_deleted = false`
      );
      for (const r of evalResult.rows) {
        await pool.query(
          'INSERT INTO mdm.dq_result (rule_id, entity_type, entity_id, passed, evaluated_at) VALUES ($1, $2, $3, $4, NOW())',
          [rule.id, entityType, r.entity_id, r.passed]
        );
        count++;
      }
    }

    // Recompute scores
    await pool.query(`
      UPDATE ${table} t SET
        dq_score = sub.dq_score, completeness = sub.completeness, last_dq_check = NOW()
      FROM (
        SELECT dr.entity_id,
          ROUND(100.0 * COUNT(*) FILTER (WHERE dr.passed AND r.severity = 'ERROR') / NULLIF(COUNT(*) FILTER (WHERE r.severity = 'ERROR'), 0), 2) AS dq_score,
          ROUND(100.0 * COUNT(*) FILTER (WHERE dr.passed) / NULLIF(COUNT(*), 0), 2) AS completeness
        FROM mdm.dq_result dr JOIN mdm.dq_rule r ON r.id = dr.rule_id
        WHERE dr.entity_type = $1
        GROUP BY dr.entity_id
      ) sub WHERE t.id = sub.entity_id
    `, [entityType]);

    results.push({ entity_type: entityType, rules: rulesResult.rows.length, results: count });
  }

  res.json({ status: 'complete', results });
}));

export default router;
