import { Router } from 'express';
import pool from '../db.js';
import { asyncHandler } from '../asyncHandler.js';

const router = Router();

router.get('/', asyncHandler(async (req, res) => {
  const { entity_type, entity_id } = req.query;
  let sql = `
    SELECT a.*, 
      CASE a.entity_type 
        WHEN 'CUSTOMER' THEN (SELECT legal_name FROM mdm.customer WHERE id = a.entity_id)
        WHEN 'PRODUCT' THEN (SELECT name FROM mdm.product WHERE id = a.entity_id)
      END AS entity_name
    FROM mdm.audit_log a WHERE 1=1`;
  const params: unknown[] = [];
  let idx = 1;

  if (entity_type) { sql += ` AND a.entity_type = $${idx++}`; params.push(entity_type); }
  if (entity_id) { sql += ` AND a.entity_id = $${idx++}`; params.push(entity_id); }

  sql += ' ORDER BY a.performed_at DESC LIMIT 100';
  const result = await pool.query(sql, params);
  res.json(result.rows);
}));

export default router;
