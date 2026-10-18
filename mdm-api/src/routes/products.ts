import { Router } from 'express';
import pool, { withUser } from '../db.js';
import { asyncHandler } from '../asyncHandler.js';

const router = Router();

router.get('/', asyncHandler(async (req, res) => {
  const { lifecycle_stage, category_id, brand, search } = req.query;
  const user = req.headers['x-mdm-user'] as string;
  const result = await withUser(user, async (client) => {
    let sql = `SELECT p.*,
      c.name AS category_name, c.code AS category_code,
      pc.name AS parent_category_name, pc.code AS parent_category_code
      FROM mdm.product p
      LEFT JOIN mdm.product_category c ON c.id = p.category_id
      LEFT JOIN mdm.product_category pc ON pc.id = c.parent_id
      WHERE p.is_deleted = false`;
    const params: unknown[] = [];
    let idx = 1;
    if (lifecycle_stage) { sql += ` AND p.lifecycle_stage = $${idx++}`; params.push(lifecycle_stage); }
    if (category_id) { sql += ` AND p.category_id = $${idx++}`; params.push(category_id); }
    if (brand) { sql += ` AND p.brand = $${idx++}`; params.push(brand); }
    if (search) { sql += ` AND (p.name ILIKE $${idx} OR p.sku ILIKE $${idx} OR p.ean ILIKE $${idx})`; params.push(`%${search}%`); idx++; }
    sql += ' ORDER BY p.updated_at DESC';
    return client.query(sql, params);
  });
  res.json(result.rows);
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const result = await withUser(user, async (client) => {
    return client.query(
      `SELECT p.*,
        c.name AS category_name, c.code AS category_code,
        pc.name AS parent_category_name, pc.code AS parent_category_code
      FROM mdm.product p
      LEFT JOIN mdm.product_category c ON c.id = p.category_id
      LEFT JOIN mdm.product_category pc ON pc.id = c.parent_id
      WHERE p.id = $1`, [req.params.id]);
  });
  if (result.rows.length === 0) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(result.rows[0]);
}));

router.post('/', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { name, sku, ean, short_desc, long_desc, brand, manufacturer, category_id, product_type, unit_of_measure, weight_kg, list_price, currency_code, hazardous, esg_rating, source_system, source_id, extended_attrs, translations, primary_image } = req.body;
  const result = await withUser(user, async (client) => {
    const r = await client.query(
      `INSERT INTO mdm.product (name, sku, ean, short_desc, long_desc, brand, manufacturer, category_id, product_type, unit_of_measure, weight_kg, list_price, currency_code, hazardous, esg_rating, source_system, source_id, extended_attrs, translations, primary_image, created_by, updated_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$21) RETURNING *`,
      [name, sku, ean, short_desc, long_desc, brand, manufacturer, category_id, product_type, unit_of_measure, weight_kg, list_price, currency_code, hazardous, esg_rating, source_system, source_id, extended_attrs || {}, translations || {}, primary_image || null, user]
    );
    const newProd = r.rows[0];
    await client.query(
      `INSERT INTO mdm.workflow_instance (entity_type, entity_id, workflow_type, current_stage, assigned_to, priority, created_by)
       VALUES ('PRODUCT', $1, 'ONBOARDING', 'DRAFT', $2, 'MEDIUM', $2)`,
      [newProd.id, user]
    );
    return r;
  });
  res.status(201).json(result.rows[0]);
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const fields = req.body;
  // Column names are interpolated into SQL: only accept columns of mdm.product
  const PRODUCT_COLUMNS = new Set(['sku', 'ean', 'name', 'short_desc', 'long_desc', 'brand', 'manufacturer', 'category_id', 'product_type',
    'unit_of_measure', 'weight_kg', 'length_cm', 'width_cm', 'height_cm', 'list_price', 'currency_code', 'hazardous', 'esg_rating',
    'certifications', 'translations', 'parent_id', 'extended_attrs', 'dq_score', 'completeness', 'primary_image', 'assets', 'lifecycle_stage', 'golden_id']);
  const keys = Object.keys(fields).filter(k => PRODUCT_COLUMNS.has(k));
  if (keys.length === 0) { res.status(400).json({ error: 'No fields to update' }); return; }
  const setClauses = keys.map((k, i) => `${k} = $${i + 2}`);
  setClauses.push(`updated_by = $${keys.length + 2}`);
  const sql = `UPDATE mdm.product SET ${setClauses.join(', ')} WHERE id = $1 RETURNING *`;
  const params = [req.params.id, ...keys.map(k => fields[k]), user];
  const result = await withUser(user, async (client) => {
    const r = await client.query(sql, params);
    if (r.rows.length > 0) {
      await client.query(
        `UPDATE mdm.product SET completeness = mdm.fn_compute_product_completeness($1) WHERE id = $1`,
        [req.params.id]
      );
      return client.query('SELECT * FROM mdm.product WHERE id = $1', [req.params.id]);
    }
    return r;
  });
  if (result.rows.length === 0) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(result.rows[0]);
}));

router.put('/:id/stage', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { stage } = req.body;
  const result = await withUser(user, async (client) => {
    return client.query(
      `UPDATE mdm.product SET lifecycle_stage = $2, updated_by = $3 WHERE id = $1 RETURNING *`,
      [req.params.id, stage, user]
    );
  });
  if (result.rows.length === 0) { res.status(404).json({ error: 'Not found' }); return; }
  res.json(result.rows[0]);
}));

router.delete('/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  await withUser(user, async (client) => {
    return client.query('UPDATE mdm.product SET is_deleted = true, updated_by = $2 WHERE id = $1', [req.params.id, user]);
  });
  res.json({ deleted: true });
}));

export default router;
