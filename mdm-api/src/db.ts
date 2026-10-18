import fs from 'fs';
import pg from 'pg';

// In Snowflake App Runtime the Postgres credentials come from the PG_CREDENTIALS secret
// mounted under /secrets; locally they come from mdm-api/.env.
function mountedSecret(field: string): string | undefined {
  try { return fs.readFileSync(`/secrets/PG_CREDENTIALS/${field}`, 'utf8').trim() || undefined; } catch { return undefined; }
}

const isRemote = !['localhost', '127.0.0.1', '::1'].includes(process.env.PG_HOST || 'localhost');

const pool = new pg.Pool({
  host: process.env.PG_HOST || 'localhost',
  port: parseInt(process.env.PG_PORT || '5432'),
  database: process.env.PG_DATABASE || 'mdm_starter',
  user: mountedSecret('username') || process.env.PG_USER || 'mdm_admin',
  password: mountedSecret('password') || process.env.PG_PASSWORD,
  max: 20,
  idleTimeoutMillis: 30000,
  ssl: isRemote ? { rejectUnauthorized: true } : false,
});

export interface AppUser {
  email: string;
  display_name: string;
  role: string;
  country_scope: string[] | null;
  is_active: boolean;
}

const userCache = new Map<string, { user: AppUser; ts: number }>();
const CACHE_TTL = 30_000;

export async function getAppUser(email: string): Promise<AppUser> {
  const cached = userCache.get(email);
  if (cached && Date.now() - cached.ts < CACHE_TTL) return cached.user;
  const result = await pool.query('SELECT * FROM mdm.app_user WHERE email = $1 AND is_active = true', [email]);
  const user: AppUser = result.rows.length > 0
    ? result.rows[0]
    : { email, display_name: email, role: 'VIEWER', country_scope: null, is_active: true };
  userCache.set(email, { user, ts: Date.now() });
  return user;
}

export async function withUser<T>(email: string, fn: (client: pg.PoolClient, appUser: AppUser) => Promise<T>): Promise<T> {
  const appUser = await getAppUser(email);
  const client = await pool.connect();
  try {
    await client.query(`SELECT set_config('app.current_user', $1, false)`, [email]);
    return await fn(client, appUser);
  } finally {
    client.release();
  }
}

export default pool;
