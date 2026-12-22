import fs from 'fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

// Delpha Data Quality over MCP (https://mcp.delpha.ai/mcp), authenticated with a live API key.
// Delpha only returns findings: nothing here writes to the MDM, proposals go through change requests.

const DELPHA_URL = process.env.DELPHA_MCP_URL || 'https://mcp.delpha.ai/mcp';

// In Snowflake App Runtime the key comes from the DELPHA_API_KEY secret mounted under /secrets;
// locally it comes from the DELPHA_API_KEY environment variable. The file name inside the mount
// depends on the runtime, so take the first non-empty file found there.
function apiKey(): string | undefined {
  const dir = '/secrets/DELPHA_API_KEY';
  try {
    for (const f of ['secret_string', ...fs.readdirSync(dir)]) {
      try { const v = fs.readFileSync(`${dir}/${f}`, 'utf8').trim(); if (v) return v; } catch { /* not this file */ }
    }
  } catch { /* not mounted */ }
  return process.env.DELPHA_API_KEY || undefined;
}

export function isConfigured(): boolean { return !!apiKey(); }

// Submission tool -> paired result tool (async submit -> poll pattern)
export const CHECKS = {
  WEBSITE: { submit: 'findAndValidateWebsite', result: 'getWebsiteResult', label: 'Website' },
  LEGAL_ID: { submit: 'findAndValidateLegalID', result: 'getLegalIDResult', label: 'Legal ID' },
  ULTIMATE_PARENT: { submit: 'findAndValidateUltimateParent', result: 'getUltimateParentResult', label: 'Ultimate parent' },
  LINKEDIN_COMPANY: { submit: 'findAndValidateLinkedInCompanyPage', result: 'getLinkedInCompanyPageResult', label: 'LinkedIn company page' },
} as const;
export type CheckType = keyof typeof CHECKS;

export interface DelphaEnvelope {
  status?: string;
  status_code?: number;
  code?: string | null;
  message?: string | null;
  job_id?: string | null;
  result?: Record<string, unknown>;
  [k: string]: unknown;
}

let client: Client | null = null;
let connecting: Promise<Client> | null = null;

async function connect(): Promise<Client> {
  if (client) return client;
  if (connecting) return connecting;
  const key = apiKey();
  if (!key) throw new Error('Delpha is not configured (DELPHA_API_KEY missing)');
  connecting = (async () => {
    const c = new Client({ name: '74software-mdm', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(DELPHA_URL), {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    });
    await c.connect(transport);
    client = c;
    return c;
  })();
  try { return await connecting; } finally { connecting = null; }
}

async function reset() {
  const c = client; client = null;
  try { await c?.close(); } catch { /* already closed */ }
}

// Tool results are JSON envelopes, either as structuredContent or as a text block
function parse(res: Awaited<ReturnType<Client['callTool']>>): DelphaEnvelope {
  if (res.structuredContent && typeof res.structuredContent === 'object') return res.structuredContent as DelphaEnvelope;
  const content = (res.content ?? []) as Array<{ type: string; text?: string }>;
  const text = content.filter(b => b.type === 'text').map(b => b.text ?? '').join('');
  try { return JSON.parse(text) as DelphaEnvelope; } catch { return { status: res.isError ? 'ERROR' : 'SUCCESS', message: text }; }
}

async function callTool(name: string, args: Record<string, unknown>, timeoutMs: number): Promise<DelphaEnvelope> {
  try {
    const c = await connect();
    return parse(await c.callTool({ name, arguments: args }, undefined, { timeout: timeoutMs }));
  } catch (e) {
    // Drop the session so the next call reconnects (expired session, network blip)
    await reset();
    throw e;
  }
}

export async function listTools(): Promise<Array<{ name: string; description?: string; inputSchema: unknown }>> {
  const c = await connect();
  const r = await c.listTools();
  return r.tools.map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
}

// Starts a job and spends credits: call once per input, never to check progress
export async function submit(type: CheckType, args: Record<string, unknown>): Promise<DelphaEnvelope> {
  return callTool(CHECKS[type].submit, args, 60_000);
}

// Reading a result never re-runs the job; status_code 202 means still running
export async function result(type: CheckType, jobId: string): Promise<DelphaEnvelope> {
  return callTool(CHECKS[type].result, { job_id: jobId }, 180_000);
}
