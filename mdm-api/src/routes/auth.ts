import { Router } from 'express';
import pool from '../db.js';
import { asyncHandler } from '../asyncHandler.js';

const router = Router();

// GET /api/auth/users — list all app users
router.get('/users', asyncHandler(async (_req, res) => {
  const result = await pool.query('SELECT * FROM mdm.app_user ORDER BY role, display_name');
  res.json(result.rows);
}));

// GET /api/auth/me — get current user profile + permissions
router.get('/me', asyncHandler(async (req, res) => {
  const email = req.headers['x-mdm-user'] as string;
  const result = await pool.query('SELECT * FROM mdm.app_user WHERE email = $1 AND is_active = true', [email]);
  if (result.rows.length === 0) {
    res.json({ email, display_name: email, role: 'VIEWER', country_scope: null, is_active: true });
    return;
  }
  res.json(result.rows[0]);
}));

// POST /api/auth/setup — run the RBAC migration (idempotent)
router.post('/setup', asyncHandler(async (_req, res) => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mdm.app_user (
      email           VARCHAR(200) PRIMARY KEY,
      display_name    VARCHAR(200) NOT NULL,
      role            VARCHAR(30)  NOT NULL DEFAULT 'VIEWER',
      country_scope   VARCHAR(10)[] DEFAULT NULL,
      entity_scope    VARCHAR(20)[] DEFAULT ARRAY['CUSTOMER','PRODUCT'],
      is_active       BOOLEAN NOT NULL DEFAULT TRUE,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    INSERT INTO mdm.app_user (email, display_name, role, country_scope) VALUES
      ('claire.dubois@example.com',  'Claire Dubois (MDM Admin)',      'ADMIN',   NULL),
      ('marc.lefevre@example.com',   'Marc Lefèvre (Finance EMEA)',    'STEWARD', ARRAY['FRA','DEU','GBR','NLD','BEL','ITA','ESP','CHE','IRL','SWE','ARE']),
      ('jessica.miller@example.com', 'Jessica Miller (Sales Americas)', 'STEWARD', ARRAY['USA','CAN','BRA','MEX']),
      ('kenji.tanaka@example.com',   'Kenji Tanaka (Viewer APAC)',     'VIEWER',  ARRAY['JPN','SGP','AUS','IND','KOR'])
    ON CONFLICT (email) DO NOTHING
  `);


  // Note: On Snowflake Postgres, the connection role has BYPASSRLS and cannot be altered.
  // RLS policies are created for documentation/correctness but filtering is enforced at app level.

  // Enable RLS
  await pool.query('ALTER TABLE mdm.customer ENABLE ROW LEVEL SECURITY');
  await pool.query('ALTER TABLE mdm.product ENABLE ROW LEVEL SECURITY');
  await pool.query('ALTER TABLE mdm.customer FORCE ROW LEVEL SECURITY');
  await pool.query('ALTER TABLE mdm.product FORCE ROW LEVEL SECURITY');

  // Policies
  await pool.query('DROP POLICY IF EXISTS customer_access ON mdm.customer');
  await pool.query('DROP POLICY IF EXISTS product_access ON mdm.product');

  await pool.query(`
    CREATE POLICY customer_access ON mdm.customer
      FOR ALL USING (
        EXISTS (
          SELECT 1 FROM mdm.app_user u
          WHERE u.email = current_setting('app.current_user', true)
            AND u.is_active = true
            AND (u.country_scope IS NULL OR mdm.customer.country_code = ANY(u.country_scope))
        )
      )
  `);

  await pool.query(`
    CREATE POLICY product_access ON mdm.product
      FOR ALL USING (
        EXISTS (
          SELECT 1 FROM mdm.app_user u
          WHERE u.email = current_setting('app.current_user', true)
            AND u.is_active = true
        )
      )
  `);

  res.json({ status: 'RBAC setup complete', users: 4, policies: ['customer_access', 'product_access'] });
}));

// GET /api/auth/debug — check RLS status
router.get('/debug', asyncHandler(async (req, res) => {
  const email = req.headers['x-mdm-user'] as string;
  const client = await pool.connect();
  try {
    await client.query(`SELECT set_config('app.current_user', $1, false)`, [email]);
    const role = await client.query('SELECT current_user, current_setting(\'app.current_user\', true) AS app_user');
    const superuser = await client.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user');
    const rlsCheck = await client.query(`SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname IN ('customer', 'product')`);
    const policies = await client.query(`SELECT polname, polcmd, polroles::text FROM pg_policy WHERE polrelid = 'mdm.customer'::regclass`);
    const custCount = await client.query('SELECT COUNT(*) FROM mdm.customer WHERE is_deleted = false');
    res.json({ role: role.rows[0], is_superuser: superuser.rows[0]?.rolsuper, bypass_rls: superuser.rows[0]?.rolbypassrls, rls: rlsCheck.rows, policies: policies.rows, customer_count: custCount.rows[0].count });
  } finally { client.release(); }
}));

export default router;
