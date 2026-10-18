// 74Software matching cascade (business requirement, customer business specification):
//   1. DUNS            -> 100%  (exact)        -> existing Golden ID returned to Salesforce
//   2. VAT number      ->  80%  (exact)        -> Finance validation
//   3. Registration No ->  80%  (exact)        -> Finance validation
//   4. Account Name    ->  20%  (similarity)   -> Finance validation
//   none               ->   0%                 -> new Golden Record, sent to Salesforce + Workday
// A rule is only evaluated when the previous one is absent or does not concur.
// There is no cumulative score. The name-similarity threshold is a demo choice, not a client rule.

export type CascadeRule = 'DUNS' | 'VAT' | 'REG_NO' | 'NAME' | 'NONE';

export const RULE_CONFIDENCE: Record<CascadeRule, number> = { DUNS: 100, VAT: 80, REG_NO: 80, NAME: 20, NONE: 0 };
export const NAME_SIMILARITY_THRESHOLD = 0.6;

export interface AccountIdentity {
  id?: string;
  golden_id?: string | null;
  legal_name: string;
  duns_number?: string | null;
  tax_id?: string | null;
  siren?: string | null;
}

export interface RuleEvaluation {
  rule: Exclude<CascadeRule, 'NONE'>;
  status: 'MATCH' | 'NO_MATCH' | 'MISSING';
  incoming: string | null;
  existing: string | null;
  similarity?: number;
}

export interface CascadeResult {
  rule: CascadeRule;
  confidence: number;
  evaluations: RuleEvaluation[];
}

// Identifiers are compared without spaces, dots, dashes or slashes ("DE 114 103 379" == "DE114103379")
export function normalizeId(v?: string | null): string | null {
  if (!v) return null;
  const n = v.toUpperCase().replace(/[\s.\-/]/g, '');
  return n.length ? n : null;
}

const LEGAL_FORMS = /\b(s\.?a\.?s?|s\.?p\.?a|s\.?a\.?b|de c\.?v|ag|se|nv|n\.?v|bv|gmbh|plc|ltd|limited|inc|corp|corporation|co|llc|pjsc|n\.?a|aktiengesellschaft|group|groupe|sa\/nv)\b/g;

export function normalizeName(v?: string | null): string {
  if (!v) return '';
  return v.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,&'()]/g, ' ')
    .replace(LEGAL_FORMS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function trigrams(s: string): string[] {
  const padded = `  ${s} `;
  const out: string[] = [];
  for (let i = 0; i < padded.length - 2; i++) out.push(padded.slice(i, i + 3));
  return out;
}

export function nameSimilarity(a: string, b: string): number {
  const na = normalizeName(a), nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = trigrams(na), tb = new Set(trigrams(nb));
  const inter = ta.filter(t => tb.has(t)).length;
  const union = new Set([...ta, ...tb]).size;
  return union === 0 ? 0 : inter / union;
}

function compareId(rule: 'DUNS' | 'VAT' | 'REG_NO', a?: string | null, b?: string | null): RuleEvaluation {
  const na = normalizeId(a), nb = normalizeId(b);
  if (!na || !nb) return { rule, status: 'MISSING', incoming: a ?? null, existing: b ?? null };
  return { rule, status: na === nb ? 'MATCH' : 'NO_MATCH', incoming: a ?? null, existing: b ?? null };
}

// Evaluate the cascade between one incoming account and one existing account
export function cascadePair(incoming: AccountIdentity, existing: AccountIdentity): CascadeResult {
  const evaluations: RuleEvaluation[] = [];
  const steps: Array<['DUNS' | 'VAT' | 'REG_NO', string | null | undefined, string | null | undefined]> = [
    ['DUNS', incoming.duns_number, existing.duns_number],
    ['VAT', incoming.tax_id, existing.tax_id],
    ['REG_NO', incoming.siren, existing.siren],
  ];
  for (const [rule, a, b] of steps) {
    const ev = compareId(rule, a, b);
    evaluations.push(ev);
    if (ev.status === 'MATCH') return { rule, confidence: RULE_CONFIDENCE[rule], evaluations };
  }
  const sim = nameSimilarity(incoming.legal_name, existing.legal_name);
  const nameEval: RuleEvaluation = {
    rule: 'NAME', status: sim >= NAME_SIMILARITY_THRESHOLD ? 'MATCH' : 'NO_MATCH',
    incoming: incoming.legal_name, existing: existing.legal_name, similarity: Math.round(sim * 100) / 100,
  };
  evaluations.push(nameEval);
  if (nameEval.status === 'MATCH') return { rule: 'NAME', confidence: RULE_CONFIDENCE.NAME, evaluations };
  return { rule: 'NONE', confidence: 0, evaluations };
}

const RULE_ORDER: CascadeRule[] = ['DUNS', 'VAT', 'REG_NO', 'NAME', 'NONE'];

// Run the cascade against the whole Golden Record stock: the earliest rule that matches wins,
// ties on NAME are broken by the highest similarity.
export function cascadeAgainstStock<T extends AccountIdentity>(incoming: AccountIdentity, stock: T[]): { result: CascadeResult; candidate: T | null } {
  let best: { result: CascadeResult; candidate: T | null } = { result: { rule: 'NONE', confidence: 0, evaluations: [] }, candidate: null };
  let bestSim = -1;
  for (const existing of stock) {
    if (incoming.id && existing.id === incoming.id) continue;
    const r = cascadePair(incoming, existing);
    if (r.rule === 'NONE') continue;
    const better = RULE_ORDER.indexOf(r.rule) < RULE_ORDER.indexOf(best.result.rule);
    const sim = r.evaluations.find(e => e.rule === 'NAME')?.similarity ?? 0;
    if (better || (r.rule === best.result.rule && r.rule === 'NAME' && sim > bestSim)) {
      best = { result: r, candidate: existing };
      bestSim = sim;
    }
    if (best.result.rule === 'DUNS') break;
  }
  return best;
}
