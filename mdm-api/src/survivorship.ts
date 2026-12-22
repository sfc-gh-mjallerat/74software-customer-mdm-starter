import type pg from 'pg';

// One survivorship engine for the merge preview and the merge itself, so what the steward
// sees in the review is exactly what gets written.
// Order: explicit pick > locked value > survivor value > fill from the other record.

export type Side = 'A' | 'B';
export type Rule = 'manual' | 'locked' | 'survivor' | 'filled' | 'empty';
export interface FieldDecision { value: unknown; from: Side | null; rule: Rule; lockedBy?: string }

export const SKIP_FIELDS = new Set([
  'id', 'golden_id', 'created_by', 'created_at', 'updated_by', 'updated_at', 'is_deleted',
  'hierarchy_path', 'hierarchy_level', 'last_dq_check', 'dnb_enriched', 'dnb_enriched_at',
  'extended_attrs', 'dq_score', 'completeness',
]);

export interface LockRow { entity_id: string; field: string; locked_by: string }

const empty = (v: unknown) => v === null || v === undefined || v === '';

export async function loadLocks(db: pg.Pool | pg.PoolClient, entityType: string, ids: string[]): Promise<LockRow[]> {
  if (await db.query(`SELECT to_regclass('mdm.field_lock') AS t`).then(r => !r.rows[0].t)) return [];
  const r = await db.query(
    'SELECT entity_id, field, locked_by FROM mdm.field_lock WHERE entity_type = $1 AND entity_id = ANY($2::uuid[])',
    [entityType, ids],
  );
  return r.rows;
}

export function decide(
  a: Record<string, unknown>, b: Record<string, unknown>, survivor: Side,
  overrides: Record<string, Side> = {}, locks: LockRow[] = [],
): Record<string, FieldDecision> {
  const rec = { A: a, B: b };
  const other: Side = survivor === 'A' ? 'B' : 'A';
  const lockOf = (side: Side, field: string) => locks.find(l => l.entity_id === rec[side].id && l.field === field);
  const out: Record<string, FieldDecision> = {};

  for (const field of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (SKIP_FIELDS.has(field)) continue;
    const pick = overrides[field];
    if (pick && !empty(rec[pick][field])) { out[field] = { value: rec[pick][field], from: pick, rule: 'manual' }; continue; }
    const lock = [survivor, other].map(s => ({ s, l: lockOf(s, field) })).find(x => x.l && !empty(rec[x.s][field]));
    if (lock) { out[field] = { value: rec[lock.s][field], from: lock.s, rule: 'locked', lockedBy: lock.l!.locked_by }; continue; }
    if (!empty(rec[survivor][field])) { out[field] = { value: rec[survivor][field], from: survivor, rule: 'survivor' }; continue; }
    if (!empty(rec[other][field])) { out[field] = { value: rec[other][field], from: other, rule: 'filled' }; continue; }
    out[field] = { value: null, from: null, rule: 'empty' };
  }
  return out;
}
