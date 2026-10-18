import fs from 'fs';
import snowflake from 'snowflake-sdk';
import { loadConfig } from './config.js';

const SF_ACCOUNT = process.env.SF_ACCOUNT || '';
const SF_USER = process.env.SF_USER || '';
const SF_PASSWORD = process.env.SF_PASSWORD || '';
const SF_WAREHOUSE = process.env.SF_WAREHOUSE || loadConfig().snowflake.warehouse;
const SF_DATABASE = process.env.SF_DATABASE || loadConfig().snowflake.database;
const DEFAULT_ROLE = process.env.SF_ROLE || 'MDM_ADMIN_ROLE';

// Snowflake App Runtime / SPCS: the service gets an OAuth token file and SNOWFLAKE_HOST.
const SPCS_TOKEN_FILE = '/snowflake/session/token';
export const isSpcs = fs.existsSync(SPCS_TOKEN_FILE) && !!process.env.SNOWFLAKE_HOST;
const SESSION_PERSONA_TABLE = `${SF_DATABASE}.MDM_ANALYTICS.APP_SESSION_PERSONA`;

export function getServiceToken(): string {
  return fs.readFileSync(SPCS_TOKEN_FILE, 'utf8').trim();
}

/** Base URL + auth headers for Snowflake REST APIs (Cortex Analyst / Agent). */
export async function restAuth(): Promise<{ host: string; headers: Record<string, string> }> {
  if (isSpcs) {
    return {
      host: process.env.SNOWFLAKE_HOST!,
      headers: { Authorization: `Bearer ${getServiceToken()}`, 'X-Snowflake-Authorization-Token-Type': 'OAUTH' },
    };
  }
  const host = `${SF_ACCOUNT.toLowerCase().replace(/_/g, '-')}.snowflakecomputing.com`;
  return { host, headers: { Authorization: `Snowflake Token="${await passwordSessionToken(host)}"` } };
}

let sessionToken: string | null = null;
let tokenExpiry = 0;

async function passwordSessionToken(host: string): Promise<string> {
  if (sessionToken && Date.now() < tokenExpiry) return sessionToken;
  const res = await fetch(`https://${host}/session/v1/login-request`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify({
      data: { ACCOUNT_NAME: SF_ACCOUNT, LOGIN_NAME: SF_USER, PASSWORD: SF_PASSWORD, CLIENT_APP_ID: 'MDM', CLIENT_APP_VERSION: '1.0' },
    }),
  });
  const body = await res.json() as { success: boolean; data?: { token: string }; message?: string };
  if (!body.success || !body.data?.token) throw new Error(`Snowflake login failed: ${body.message || 'unknown'}`);
  sessionToken = body.data.token;
  tokenExpiry = Date.now() + 3_500_000;
  return sessionToken;
}

// One connection per persona role.
// Local: sessions may be restricted (USE ROLE not allowed), so each persona opens a
// connection directly with its Snowflake role.
// SPCS: a service can only use its owner role, so each persona gets its own session and
// the session is registered in APP_SESSION_PERSONA; RAP_REGION reads that mapping.
const connections = new Map<string, Promise<snowflake.Connection>>();

function connectionOptions(role: string): snowflake.ConnectionOptions {
  const common = { warehouse: SF_WAREHOUSE, database: SF_DATABASE, schema: 'MDM_ANALYTICS' };
  if (isSpcs) {
    return {
      ...common,
      account: process.env.SNOWFLAKE_ACCOUNT || '',
      accessUrl: `https://${process.env.SNOWFLAKE_HOST}`,
      authenticator: 'OAUTH',
      token: getServiceToken(),
    };
  }
  return { ...common, account: SF_ACCOUNT, username: SF_USER, password: SF_PASSWORD, role, authenticator: 'SNOWFLAKE' };
}

function getConnection(role: string): Promise<snowflake.Connection> {
  const existing = connections.get(role);
  if (existing) {
    return existing.then(conn => {
      if (conn.isUp()) return conn;
      connections.delete(role);
      return getConnection(role);
    });
  }
  const pending = new Promise<snowflake.Connection>((resolve, reject) => {
    const conn = snowflake.createConnection(connectionOptions(role));
    conn.connect(async (err) => {
      if (err) { connections.delete(role); reject(err); return; }
      try {
        if (isSpcs) {
          await execSql(conn, `INSERT INTO ${SESSION_PERSONA_TABLE} (session_id, persona_role) SELECT CURRENT_SESSION(), ?`, [role]);
        }
        console.log(`Snowflake connected (${isSpcs ? `service session as ${role}` : role})`);
        resolve(conn);
      } catch (e) {
        connections.delete(role);
        reject(e);
      }
    });
  });
  connections.set(role, pending);
  return pending;
}

function execSql(conn: snowflake.Connection, sql: string, binds?: snowflake.Binds): Promise<Record<string, unknown>[]> {
  return new Promise((resolve, reject) => {
    conn.execute({
      sqlText: sql,
      binds,
      complete: (err, _stmt, rows) => {
        if (err) reject(err);
        else resolve((rows || []) as Record<string, unknown>[]);
      },
    });
  });
}

export async function sfQuery(sql: string, role?: string): Promise<Record<string, unknown>[]> {
  const persona = role || (isSpcs ? 'MDM_ADMIN_ROLE' : DEFAULT_ROLE);
  const conn = await getConnection(persona);
  return execSql(conn, sql);
}

// Build ROLE_MAP from config users
const ROLE_MAP: Record<string, string> = {};
for (const u of loadConfig().users) {
  ROLE_MAP[u.email] = u.sf_role;
}

export function getSnowflakeRole(email: string): string {
  return ROLE_MAP[email] || 'MDM_VIEWER_ROLE';
}
