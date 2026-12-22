import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from '../mdm-api/node_modules/pg/lib/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const action = process.argv[2];
if (!['init', 'reset'].includes(action)) throw new Error('Use init or reset');
if (process.env.DEMO_MODE !== 'true') throw new Error('DEMO_MODE=true is required');
for (const key of ['PG_HOST', 'PG_DATABASE', 'PG_USER', 'PG_PASSWORD']) {
  if (!process.env[key]) throw new Error(`Missing ${key}`);
}
if (action === 'reset' && !process.argv.includes('--confirm-reset')) {
  throw new Error('Reset destroys ALL MDM demo data. Re-run with --confirm-reset only in your isolated sandbox.');
}
const remote = !['localhost', '127.0.0.1', '::1'].includes(process.env.PG_HOST);
const client = new pg.Client({
  host: process.env.PG_HOST, port: Number(process.env.PG_PORT || 5432),
  database: process.env.PG_DATABASE, user: process.env.PG_USER, password: process.env.PG_PASSWORD,
  ssl: remote ? { rejectUnauthorized: true } : false,
});
const migrations = ['001_schema.sql', '002_audit_triggers.sql', '003_seed_data.sql',
  '004_rbac.sql', '006_axway_governance.sql', '007_dq_single_score.sql',
  '008_delpha.sql', '009_merge_lineage_locks.sql'];
try {
  await client.connect();
  if (action === 'init') {
    const exists = await client.query("SELECT to_regclass('mdm.customer') AS existing");
    if (exists.rows[0].existing) throw new Error('MDM already exists; init only accepts an empty sandbox.');
  }
  await client.query('BEGIN');
  await client.query("SELECT set_config('app.current_user', 'claire.dubois@example.com', true)");
  for (const file of action === 'init' ? migrations : ['005_demo_reset.sql']) {
    await client.query(fs.readFileSync(path.join(root, 'postgres', file), 'utf8'));
    console.log(`Applied ${file}`);
  }
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error(`Database operation failed (${error.code || 'validation'}); no credentials printed. Check your isolated sandbox configuration and migration prerequisites.`);
  process.exitCode = 1;
} finally {
  await client.end();
}
