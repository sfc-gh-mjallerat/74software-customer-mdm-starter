// Delpha Data Quality checks on a Golden Record (Delpha MCP, called by the MDM API)
import { getCurrentUserEmail } from '../context/UserContext';

export type DelphaCheckType = 'WEBSITE' | 'LEGAL_ID' | 'ULTIMATE_PARENT' | 'LINKEDIN_COMPANY';

export interface DelphaProposal { field_name: string; field_label: string; new_value: string; current_value: string | null; detail?: string }

export interface DelphaCheck {
  id: number;
  golden_id: string;
  check_type: DelphaCheckType;
  tool_name: string;
  input: Record<string, unknown>;
  job_id: string | null;
  status: 'RUNNING' | 'DONE' | 'ERROR';
  result: Record<string, unknown> | null;
  error: string | null;
  created_by: string;
  created_at: string;
  completed_at: string | null;
  proposals: DelphaProposal[];
  cached?: boolean;
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('x-mdm-user', getCurrentUserEmail());
  if (init?.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(`/api/delpha${url}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || body.detail || `${res.status} ${res.statusText}`);
  return body as T;
}

export const delphaApi = {
  status: () => call<{ configured: boolean }>('/status'),
  checks: (goldenId: string) => call<DelphaCheck[]>(`/checks?golden_id=${encodeURIComponent(goldenId)}`),
  run: (goldenId: string, checkType: DelphaCheckType) =>
    call<DelphaCheck>('/checks', { method: 'POST', body: JSON.stringify({ golden_id: goldenId, check_type: checkType }) }),
  propose: (checkId: number, fieldName: string) =>
    call<{ id: number; approver_role: string }>(`/checks/${checkId}/propose`, { method: 'POST', body: JSON.stringify({ field_name: fieldName }) }),
};

export const DELPHA_CHECKS: Array<{ type: DelphaCheckType; label: string; hint: string }> = [
  { type: 'WEBSITE', label: 'Website', hint: 'Find and validate the official website' },
  { type: 'LEGAL_ID', label: 'Legal ID', hint: 'Registration number checked against the national registry' },
  { type: 'ULTIMATE_PARENT', label: 'Ultimate parent', hint: 'Commercial parent with GLEIF evidence (needs a website)' },
  { type: 'LINKEDIN_COMPANY', label: 'LinkedIn page', hint: 'Find and validate the LinkedIn company page' },
];
