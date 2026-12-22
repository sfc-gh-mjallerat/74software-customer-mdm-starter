// 74Software business flows: intake cascade, Finance decision, field-level approvals, sync log
import { getCurrentUserEmail } from '../context/UserContext';

export type CascadeRule = 'DUNS' | 'VAT' | 'REG_NO' | 'NAME' | 'NONE';

export interface RuleEvaluation {
  rule: Exclude<CascadeRule, 'NONE'>;
  status: 'MATCH' | 'NO_MATCH' | 'MISSING';
  incoming: string | null;
  existing: string | null;
  similarity?: number;
}

export interface IntakePayload {
  source_system: 'SFDC_AXWAY' | 'SFDC_SBS';
  source_id: string;
  legal_name: string;
  duns_number?: string | null;
  tax_id?: string | null;
  siren?: string | null;
  address_line1?: string | null;
  city?: string | null;
  postal_code?: string | null;
  country_code: string;
  segment?: string | null;
  customer_type?: string | null;
  company_size?: string | null;
}

export interface IntakeSample extends IntakePayload { key: string; label: string }

export interface IntakeRequest {
  id: number;
  source_system: string;
  source_id: string;
  payload: IntakePayload;
  matched_rule: CascadeRule;
  match_confidence: number | string;
  match_detail: { evaluations: RuleEvaluation[] };
  candidate_customer_id: string | null;
  candidate_golden_id: string | null;
  candidate_name: string | null;
  candidate_source?: string | null;
  candidate_country?: string | null;
  status: 'AUTO_LINKED' | 'PENDING_FINANCE' | 'LINKED' | 'CREATED';
  golden_id: string | null;
  decided_by: string | null;
  decided_at: string | null;
  created_by: string;
  created_at: string;
}

export interface ChangeRequest {
  id: number;
  customer_id: string;
  customer_name: string;
  country_code: string;
  region: string | null;
  golden_id: string | null;
  field_name: string;
  field_label: string;
  old_value: string | null;
  new_value: string | null;
  source_system: string;
  approver_role: 'FINANCE' | 'SALES';
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requested_by: string;
  requested_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_comment: string | null;
}

export interface GovernedField { field: string; label: string; approver: 'FINANCE' | 'SALES' }

export interface SyncEvent {
  id: number;
  golden_id: string | null;
  customer_id: string | null;
  customer_name: string | null;
  target_system: string;
  event_type: string;
  payload: Record<string, unknown>;
  status: string;
  created_by: string;
  created_at: string;
}

export interface RegionCoverage { region: string; golden_records: number; source_records: number; duns_pct: number; vat_pct: number }

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('x-mdm-user', getCurrentUserEmail());
  if (init?.body) headers.set('Content-Type', 'application/json');
  const res = await fetch(`/api/axway${url}`, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || body.detail || `${res.status} ${res.statusText}`);
  return body as T;
}

export const axwayApi = {
  samples: () => call<IntakeSample[]>('/intake/samples'),
  intakes: () => call<IntakeRequest[]>('/intake'),
  submitIntake: (p: IntakePayload) => call<IntakeRequest>('/intake', { method: 'POST', body: JSON.stringify(p) }),
  decide: (id: number, decision: 'LINK' | 'CREATE') => call<IntakeRequest>(`/intake/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision }) }),
  changeRequests: () => call<ChangeRequest[]>('/change-requests'),
  fields: () => call<GovernedField[]>('/change-requests/fields'),
  requestChange: (body: { customer_id: string; field_name: string; new_value: string; source_system?: string }) =>
    call<ChangeRequest>('/change-requests', { method: 'POST', body: JSON.stringify(body) }),
  decideChange: (id: number, decision: 'APPROVE' | 'REJECT', comment?: string) =>
    call<ChangeRequest>(`/change-requests/${id}/decision`, { method: 'POST', body: JSON.stringify({ decision, comment }) }),
  syncEvents: () => call<SyncEvent[]>('/sync-events'),
  regions: () => call<RegionCoverage[]>('/regions'),
};

export const RULE_LABEL: Record<CascadeRule, string> = {
  DUNS: 'DUNS', VAT: 'VAT number', REG_NO: 'Registration No.', NAME: 'Account Name', NONE: 'No match',
};

export const SYSTEM_LABEL: Record<string, string> = {
  SFDC_AXWAY: 'Salesforce Axway', SFDC_SBS: 'Salesforce SBS', WORKDAY: 'Workday', MDM_HUB: 'MDM Hub (steward)', DELPHA: 'Delpha (data quality)',
};

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
}
