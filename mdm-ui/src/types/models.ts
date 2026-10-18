export interface Customer {
  id: string;
  golden_id: string | null;
  source_system: string;
  source_id: string;
  lifecycle_stage: string;
  legal_name: string;
  trade_name: string | null;
  tax_id: string | null;
  duns_number: string | null;
  siren: string | null;
  siret: string | null;
  address_line1: string | null;
  city: string | null;
  postal_code: string | null;
  country_code: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  customer_type: string | null;
  segment: string | null;
  industry_code: string | null;
  parent_id: string | null;
  dq_score: number | null;
  completeness: number | null;
  extended_attrs: Record<string, unknown>;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Product {
  id: string;
  golden_id: string | null;
  source_system: string;
  source_id: string;
  lifecycle_stage: string;
  sku: string | null;
  ean: string | null;
  name: string;
  short_desc: string | null;
  long_desc: string | null;
  brand: string | null;
  manufacturer: string | null;
  category_id: number | null;
  product_type: string | null;
  unit_of_measure: string | null;
  weight_kg: number | null;
  list_price: number | null;
  currency_code: string | null;
  hazardous: boolean;
  esg_rating: string | null;
  dq_score: number | null;
  completeness: number | null;
  translations: Record<string, Record<string, string>>;
  extended_attrs: Record<string, unknown>;
  primary_image: string | null;
  category_name?: string | null;
  category_code?: string | null;
  parent_category_name?: string | null;
  parent_category_code?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface MatchCandidate {
  id: number;
  entity_type: string;
  entity_id_a: string;
  entity_id_b: string;
  match_score: number;
  match_method: string;
  match_fields: Record<string, unknown>;
  status: string;
}

export interface WorkflowInstance {
  id: number;
  entity_type: string;
  entity_id: string;
  workflow_type: string;
  current_stage: string;
  assigned_to: string | null;
  priority: string;
  created_at: string;
  entity_name?: string;
}

export interface AuditEntry {
  id: number;
  entity_type: string;
  entity_id: string;
  action: string;
  changed_fields: Record<string, { old: unknown; new: unknown }> | null;
  performed_by: string;
  performed_at: string;
  entity_name?: string;
}

export interface DqRuleResult {
  rule_code: string;
  rule_name: string;
  rule_type: string;
  severity: string;
  total: number;
  passed: number;
  failed: number;
  pass_rate: number;
}

export interface DqRule {
  id: number;
  entity_type: string;
  rule_code: string;
  rule_name: string;
  rule_type: string;
  category: string | null;
  sql_expression: string;
  severity: string;
  is_active: boolean;
  created_at: string;
  total: number;
  passed: number;
  failed: number;
}

export interface GoldenRecord {
  golden_id: string;
  entity_type: string;
  golden_name: string;
  dq_score: number | null;
  lifecycle_stage: string;
  sources: { id: string; source_system: string; source_id: string; name: string; is_deleted: boolean; dq_score: number | null; lifecycle_stage: string }[];
  active_count: number;
  merged_count: number;
}

export interface GoldenRecordDetail {
  golden_id: string;
  entity_type: string;
  survivor: Customer | Product;
  merged: (Customer | Product)[];
  xrefs: { id: string; source_system: string; source_id: string; is_survivor: boolean }[];
  merge_history: { id: number; survivor_id: string; merged_id: string; survivorship: Record<string, { source: string; value: unknown }>; merged_by: string; merged_at: string; survivor_name: string; merged_name: string }[];
  audit_trail: AuditEntry[];
}

export type LifecycleStage = 'DRAFT' | 'REVIEW' | 'VALIDATED' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED'
  | 'ENRICHMENT' | 'APPROVED' | 'PUBLISHED' | 'DISCONTINUED';

export const STAGE_COLORS: Record<string, string> = {
  DRAFT: '#78909C',
  REVIEW: '#FFA726',
  VALIDATED: '#9AC31C',
  ACTIVE: '#66BB6A',
  SUSPENDED: '#EF5350',
  ARCHIVED: '#9E9E9E',
  ENRICHMENT: '#AB47BC',
  APPROVED: '#9AC31C',
  PUBLISHED: '#66BB6A',
  DISCONTINUED: '#9E9E9E',
};

export const CUSTOMER_STAGES = ['DRAFT', 'REVIEW', 'VALIDATED', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const;
export const PRODUCT_STAGES  = ['DRAFT', 'ENRICHMENT', 'REVIEW', 'APPROVED', 'PUBLISHED', 'DISCONTINUED'] as const;

export const CUSTOMER_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['REVIEW'],
  REVIEW: ['VALIDATED', 'DRAFT'],
  VALIDATED: ['ACTIVE'],
  ACTIVE: ['SUSPENDED', 'ARCHIVED'],
  SUSPENDED: ['ACTIVE'],
};

export const PRODUCT_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['ENRICHMENT'],
  ENRICHMENT: ['REVIEW'],
  REVIEW: ['APPROVED', 'ENRICHMENT'],
  APPROVED: ['PUBLISHED'],
  PUBLISHED: ['DISCONTINUED'],
};

export const WORKFLOW_TYPES = ['ONBOARDING', 'ENRICHMENT', 'MERGE', 'DEACTIVATION'] as const;

export const WORKFLOW_TARGET_STAGES: Record<string, Record<string, string>> = {
  ONBOARDING:   { CUSTOMER: 'ACTIVE',       PRODUCT: 'PUBLISHED' },
  ENRICHMENT:   { CUSTOMER: 'VALIDATED',     PRODUCT: 'REVIEW' },
  MERGE:        { CUSTOMER: 'ACTIVE',        PRODUCT: 'APPROVED' },
  DEACTIVATION: { CUSTOMER: 'ARCHIVED',      PRODUCT: 'DISCONTINUED' },
};

export function getWorkflowStages(entityType: string, workflowType: string): string[] {
  // Deactivation has its own short approval path
  if (workflowType === 'DEACTIVATION') {
    const terminal = entityType === 'PRODUCT' ? 'DISCONTINUED' : 'ARCHIVED';
    return ['DRAFT', 'REVIEW', terminal];
  }
  const all: string[] = entityType === 'CUSTOMER' ? [...CUSTOMER_STAGES] : [...PRODUCT_STAGES];
  const target = WORKFLOW_TARGET_STAGES[workflowType]?.[entityType];
  if (!target) return all;
  const targetIdx = all.indexOf(target);
  if (targetIdx === -1) return all;
  return all.slice(0, targetIdx + 1);
}
