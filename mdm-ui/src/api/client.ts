import type { Customer, Product, MatchCandidate, WorkflowInstance, AuditEntry, DqRuleResult, DqRule, GoldenRecord, GoldenRecordDetail } from '../types/models';
import { getCurrentUserEmail } from '../context/UserContext';

const API = '/api';

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('x-mdm-user', getCurrentUserEmail());
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`;
    try {
      const body = await res.json();
      detail = body.detail || body.error || detail;
      if (body.constraint) detail += ` [${body.constraint}]`;
    } catch { /* no JSON body */ }
    throw new Error(detail);
  }
  return res.json();
}

export const customersApi = {
  list: (params?: URLSearchParams) => fetchJson<Customer[]>(`${API}/customers?${params ?? ''}`),
  get: (id: string) => fetchJson<Customer>(`${API}/customers/${id}`),
  create: (data: Partial<Customer>) => fetchJson<Customer>(`${API}/customers`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  update: (id: string, data: Partial<Customer>) => fetchJson<Customer>(`${API}/customers/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  delete: (id: string) => fetchJson<void>(`${API}/customers/${id}`, { method: 'DELETE' }),
  changeStage: (id: string, stage: string) => fetchJson<Customer>(`${API}/customers/${id}/stage`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage }) }),
  search: (q: string) => fetchJson<Customer[]>(`${API}/customers/search?q=${encodeURIComponent(q)}`),
};

export const productsApi = {
  list: (params?: URLSearchParams) => fetchJson<Product[]>(`${API}/products?${params ?? ''}`),
  get: (id: string) => fetchJson<Product>(`${API}/products/${id}`),
  create: (data: Partial<Product>) => fetchJson<Product>(`${API}/products`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  update: (id: string, data: Partial<Product>) => fetchJson<Product>(`${API}/products/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) }),
  delete: (id: string) => fetchJson<void>(`${API}/products/${id}`, { method: 'DELETE' }),
  changeStage: (id: string, stage: string) => fetchJson<Product>(`${API}/products/${id}/stage`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stage }) }),
};

export const matchApi = {
  list: (entityType?: string) => fetchJson<MatchCandidate[]>(`${API}/matches?entity_type=${entityType ?? ''}`),
  resolve: (id: number, action: 'CONFIRMED' | 'REJECTED', opts?: { survivor_id?: string; field_overrides?: Record<string, 'A' | 'B'> }) =>
    fetchJson<void>(`${API}/matches/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status: action, ...opts }) }),
  scan: (entityType?: string) => fetchJson<{ status: string; results: { type: string; stage0_fuzzy: number; stage1_composite: number }[] }>(`${API}/matches/scan`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entity_type: entityType }) }),
  enrich: () => fetchJson<{ status: string; results: { type: string; embedding: number; llm: number }[] }>(`${API}/matches/enrich`, { method: 'POST' }),
  aiDedup: (id: number) => fetchJson<{ status: string; candidate: MatchCandidate }>(`${API}/matches/${id}/ai-dedup`, { method: 'POST' }),
};

export const workflowApi = {
  list: () => fetchJson<WorkflowInstance[]>(`${API}/workflows`),
  create: (body: { entity_type: string; entity_id: string; workflow_type: string; priority?: string; assigned_to?: string }) => fetchJson<WorkflowInstance>(`${API}/workflows`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  advance: (id: number, action: string, comment?: string) => fetchJson<void>(`${API}/workflows/${id}/advance`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, comment }) }),
};

export const auditApi = {
  list: (entityType?: string, entityId?: string) => fetchJson<AuditEntry[]>(`${API}/audit?entity_type=${entityType ?? ''}&entity_id=${entityId ?? ''}`),
};

export const dqApi = {
  entity: (entityType: string, id: string) => fetchJson<{ rule_code: string; rule_name: string; rule_type: string; severity: string; passed: boolean }[]>(`${API}/dq/entity/${entityType}/${id}`),
  summary: () => fetchJson<DqRuleResult[]>(`${API}/dq/summary`),
  run: (entityType: string) => fetchJson<void>(`${API}/dq/run/${entityType}`, { method: 'POST' }),
  runAll: () => fetchJson<void>(`${API}/dq/run`, { method: 'POST' }),
  listRules: () => fetchJson<DqRule[]>(`${API}/dq/rules`),
  createRule: (body: Partial<DqRule>) => fetchJson<DqRule>(`${API}/dq/rules`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  updateRule: (id: number, body: Partial<DqRule>) => fetchJson<DqRule>(`${API}/dq/rules/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  deleteRule: (id: number) => fetchJson<void>(`${API}/dq/rules/${id}`, { method: 'DELETE' }),
};

export const adminApi = {
  resetDemo: () => fetchJson<{ status: string }>(`${API}/admin/reset`, { method: 'POST' }),
};

export const statsApi = {
  dashboard: () => fetchJson<DashboardStats>(`${API}/stats/dashboard`),
};

export const goldenApi = {
  list: () => fetchJson<GoldenRecord[]>(`${API}/golden`),
  get: (id: string) => fetchJson<GoldenRecordDetail>(`${API}/golden/${encodeURIComponent(id)}`),
  bulkStage: (entityType: string, ids: string[], stage: string) =>
    fetchJson<{ updated: number }>(`${API}/golden/bulk-stage`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entity_type: entityType, ids, stage }) }),
  bulkUpdate: (entityType: string, ids: string[], fields: Record<string, string>) =>
    fetchJson<{ updated: number }>(`${API}/golden/bulk-update`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entity_type: entityType, ids, fields }) }),
};

export interface DashboardStats {
  total_customers: number;
  total_products: number;
  avg_dq_score_customers: number;
  avg_dq_score_products: number;
  avg_completeness_customers: number;
  avg_completeness_products: number;
  published_customers: number;
  golden_customers: number;
  mastered_records: number;
  live_records: number;
  published_products: number;
  pending_workflows: number;
  pending_matches: number;
  customers_by_stage: Record<string, number>;
  products_by_stage: Record<string, number>;
  customers_by_country: { country: string; count: number }[];
  customers_by_type: { type: string; count: number }[];
  customers_by_segment: { segment: string; count: number }[];
  products_by_brand: { brand: string; count: number }[];
  dq_by_type: { rule_type: string; rule_count: number; pass_rate: number }[];
  activity_summary: { entity_type: string; action: string; count: number }[];
}
