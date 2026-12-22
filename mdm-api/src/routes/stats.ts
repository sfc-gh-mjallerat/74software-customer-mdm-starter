import { Router } from 'express';
import pool from '../db.js';
import { asyncHandler } from '../asyncHandler.js';

const router = Router();

router.get('/dashboard', asyncHandler(async (_req, res) => {
  const [customers, products, workflows, matches, custExtra, prodExtra, recentAudit, dqRules, golden] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int AS total, AVG(dq_score)::float AS avg_dq, lifecycle_stage, country_code FROM mdm.customer WHERE is_deleted = false GROUP BY lifecycle_stage, country_code`),
    pool.query(`SELECT COUNT(*)::int AS total, AVG(dq_score)::float AS avg_dq, lifecycle_stage FROM mdm.product WHERE is_deleted = false GROUP BY lifecycle_stage`),
    pool.query(`SELECT COUNT(*)::int AS total FROM mdm.workflow_instance WHERE completed_at IS NULL`),
    pool.query(`SELECT COUNT(*)::int AS total FROM mdm.match_candidate WHERE status = 'PENDING'`),
    pool.query(`SELECT AVG(completeness)::float AS avg_completeness, customer_type, segment, COUNT(*)::int AS cnt FROM mdm.customer WHERE is_deleted = false GROUP BY customer_type, segment`),
    pool.query(`SELECT AVG(completeness)::float AS avg_completeness, brand, COUNT(*)::int AS cnt FROM mdm.product WHERE is_deleted = false GROUP BY brand`),
    pool.query(`SELECT entity_type, action, COUNT(*)::int AS cnt FROM mdm.audit_log WHERE performed_at > NOW() - INTERVAL '30 days' GROUP BY entity_type, action ORDER BY entity_type, action`),
    pool.query(`SELECT r.rule_type, COUNT(DISTINCT r.id)::int AS rule_count, COUNT(CASE WHEN d.passed THEN 1 END)::int AS pass_count, COUNT(d.id)::int AS eval_count FROM mdm.dq_rule r LEFT JOIN mdm.dq_result d ON d.rule_id = r.id WHERE r.is_active = true GROUP BY r.rule_type`),
    // Unique customers = distinct Golden Records (source records not yet mastered are not counted)
    pool.query(`SELECT COUNT(DISTINCT golden_id)::int AS total,
                       COUNT(*) FILTER (WHERE golden_id IS NOT NULL)::int AS mastered,
                       COUNT(*)::int AS records
                FROM mdm.customer WHERE is_deleted = false AND lifecycle_stage <> 'ARCHIVED'`),
  ]);

  const custByStage: Record<string, number> = {};
  const custByCountry: Record<string, number> = {};
  let totalCustomers = 0;
  let dqSumC = 0, dqCountC = 0;

  for (const row of customers.rows) {
    custByStage[row.lifecycle_stage] = (custByStage[row.lifecycle_stage] || 0) + row.total;
    if (row.country_code) custByCountry[row.country_code] = (custByCountry[row.country_code] || 0) + row.total;
    totalCustomers += row.total;
    if (row.avg_dq != null) { dqSumC += row.avg_dq * row.total; dqCountC += row.total; }
  }

  const prodByStage: Record<string, number> = {};
  let totalProducts = 0;
  let dqSumP = 0, dqCountP = 0;

  for (const row of products.rows) {
    prodByStage[row.lifecycle_stage] = (prodByStage[row.lifecycle_stage] || 0) + row.total;
    totalProducts += row.total;
    if (row.avg_dq != null) { dqSumP += row.avg_dq * row.total; dqCountP += row.total; }
  }

  // Customer completeness + segments
  let complSumC = 0, complCountC = 0;
  const custByType: Record<string, number> = {};
  const custBySegment: Record<string, number> = {};
  for (const row of custExtra.rows) {
    if (row.avg_completeness != null) { complSumC += row.avg_completeness * row.cnt; complCountC += row.cnt; }
    if (row.customer_type) custByType[row.customer_type] = (custByType[row.customer_type] || 0) + row.cnt;
    if (row.segment) custBySegment[row.segment] = (custBySegment[row.segment] || 0) + row.cnt;
  }

  // Product completeness + top brands
  let complSumP = 0, complCountP = 0;
  const prodByBrand: Record<string, number> = {};
  for (const row of prodExtra.rows) {
    if (row.avg_completeness != null) { complSumP += row.avg_completeness * row.cnt; complCountP += row.cnt; }
    if (row.brand) prodByBrand[row.brand] = (prodByBrand[row.brand] || 0) + row.cnt;
  }

  // Recent audit activity summary (last 30 days)
  const activitySummary: { entity_type: string; action: string; count: number }[] = [];
  for (const row of recentAudit.rows) {
    activitySummary.push({ entity_type: row.entity_type, action: row.action, count: row.cnt });
  }

  // DQ rules by type
  const dqByType: { rule_type: string; rule_count: number; pass_rate: number }[] = [];
  for (const row of dqRules.rows) {
    dqByType.push({
      rule_type: row.rule_type,
      rule_count: row.rule_count,
      pass_rate: row.eval_count > 0 ? Math.round((row.pass_count / row.eval_count) * 100) : 0,
    });
  }

  const publishedCustomers = custByStage['ACTIVE'] || 0;
  const publishedProducts = prodByStage['PUBLISHED'] || 0;

  res.json({
    total_customers: totalCustomers,
    golden_customers: golden.rows[0].total,
    // Mastering rate: share of live source records linked to a Golden Record
    mastered_records: golden.rows[0].mastered,
    live_records: golden.rows[0].records,
    total_products: totalProducts,
    avg_dq_score_customers: dqCountC > 0 ? dqSumC / dqCountC : 0,
    avg_dq_score_products: dqCountP > 0 ? dqSumP / dqCountP : 0,
    avg_completeness_customers: complCountC > 0 ? complSumC / complCountC : 0,
    avg_completeness_products: complCountP > 0 ? complSumP / complCountP : 0,
    published_customers: publishedCustomers,
    published_products: publishedProducts,
    pending_workflows: workflows.rows[0].total,
    pending_matches: matches.rows[0].total,
    customers_by_stage: custByStage,
    products_by_stage: prodByStage,
    customers_by_country: Object.entries(custByCountry).map(([country, count]) => ({ country, count })),
    customers_by_type: Object.entries(custByType).map(([type, count]) => ({ type, count })),
    customers_by_segment: Object.entries(custBySegment).map(([segment, count]) => ({ segment, count })),
    products_by_brand: Object.entries(prodByBrand).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([brand, count]) => ({ brand, count })),
    dq_by_type: dqByType,
    activity_summary: activitySummary,
  });
}));

// GET /api/stats/inbox — live work counts for the navigation badges and the notification bell
router.get('/inbox', asyncHandler(async (_req, res) => {
  const [counts, items] = await Promise.all([
    pool.query(`SELECT
        (SELECT COUNT(*)::int FROM mdm.change_request WHERE status = 'PENDING')              AS approvals,
        (SELECT COUNT(*)::int FROM mdm.intake_request WHERE status = 'PENDING_FINANCE')      AS intake,
        (SELECT COUNT(*)::int FROM mdm.match_candidate WHERE status = 'PENDING')             AS matches,
        (SELECT COUNT(*)::int FROM mdm.workflow_instance WHERE completed_at IS NULL)         AS workflows`),
    pool.query(`
      (SELECT 'approval' AS type, '/approvals' AS path, requested_at AS at,
              field_label || ' change on ' || COALESCE(golden_id, 'record') || ' — ' || approver_role || ' approval' AS text
         FROM mdm.change_request WHERE status = 'PENDING' ORDER BY requested_at DESC LIMIT 5)
      UNION ALL
      (SELECT 'intake', '/intake', created_at,
              COALESCE(payload->>'legal_name', payload->>'name', source_id) || ' from ' || source_system || ' awaits Finance (' || matched_rule || ' match)'
         FROM mdm.intake_request WHERE status = 'PENDING_FINANCE' ORDER BY created_at DESC LIMIT 5)
      UNION ALL
      (SELECT 'merge', '/match-merge', merged_at, 'Merge by ' || merged_by || ' (' || entity_type || ')'
         FROM mdm.merge_history ORDER BY merged_at DESC LIMIT 3)
      ORDER BY at DESC LIMIT 10`),
  ]);
  res.json({ counts: counts.rows[0], items: items.rows });
}));

export default router;
