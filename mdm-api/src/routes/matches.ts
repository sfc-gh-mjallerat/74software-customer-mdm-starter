import { Router, type Request, type Response } from 'express';
import type pg from 'pg';
import pool, { getAppUser } from '../db.js';
import { decide, loadLocks } from '../survivorship.js';
import { asyncHandler } from '../asyncHandler.js';
import { sfQuery } from '../snowflake.js';
import { cascadePair } from '../cascade.js';

const router = Router();

function esc(s: string): string { return s.replace(/'/g, "''").replace(/\\/g, '\\\\'); }

router.get('/', asyncHandler(async (req, res) => {
  const { entity_type } = req.query;
  let sql = `SELECT mc.* FROM mdm.match_candidate mc WHERE mc.status = $1
    AND NOT EXISTS (SELECT 1 FROM mdm.customer c WHERE c.id IN (mc.entity_id_a, mc.entity_id_b) AND c.is_deleted = true)
    AND NOT EXISTS (SELECT 1 FROM mdm.product  p WHERE p.id IN (mc.entity_id_a, mc.entity_id_b) AND p.is_deleted = true)`;
  const params: unknown[] = ['PENDING'];
  if (entity_type) { sql += ' AND mc.entity_type = $2'; params.push(entity_type); }
  sql += ' ORDER BY mc.match_score DESC';
  const result = await pool.query(sql, params);
  res.json(result.rows);
}));

// POST /api/matches/scan — run the full matching pipeline
router.post('/scan', asyncHandler(async (req, res) => {
  const { entity_type } = req.body;
  const types = entity_type ? [entity_type.toUpperCase()] : ['CUSTOMER', 'PRODUCT'];
  const results: { type: string; stage0_fuzzy: number; stage1_composite: number }[] = [];

  for (const eType of types) {
    const table = eType === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';
    const nameCol = eType === 'CUSTOMER' ? 'legal_name' : 'name';
    let fuzzyCount = 0, compositeCount = 0, embeddingCount = 0, llmCount = 0;

    // Fetch all active entities
    const entities = (await pool.query(
      `SELECT id, ${nameCol} AS name, ${eType === 'CUSTOMER' ? 'golden_id, duns_number, siren, tax_id, city, country_code, segment, industry_code, trade_name' : 'sku, ean, brand, manufacturer'} FROM ${table} WHERE is_deleted = false${eType === 'CUSTOMER' ? " AND lifecycle_stage <> 'ARCHIVED'" : ''}`
    )).rows;

    // Skip if too few
    if (entities.length < 2) continue;

    // Check existing pending pairs to avoid duplicates
    const existing = new Set<string>();
    const existingRows = (await pool.query(
      `SELECT entity_id_a, entity_id_b FROM mdm.match_candidate WHERE entity_type = $1 AND status = 'PENDING'`, [eType]
    )).rows;
    existingRows.forEach((r: { entity_id_a: string; entity_id_b: string }) => {
      existing.add(`${r.entity_id_a}|${r.entity_id_b}`);
      existing.add(`${r.entity_id_b}|${r.entity_id_a}`);
    });

    // ============================================
    // STAGE 0: Postgres fuzzy (pg_trgm) — fast, pure name similarity
    // ============================================
    // Customers follow the 74Software cascade only (stage 1) — no free name-similarity pre-pass
    const fuzzyRows = eType === 'CUSTOMER' ? [] : (await pool.query(
      `SELECT a.id AS id_a, b.id AS id_b,
              ROUND((similarity(a.${nameCol}, b.${nameCol}) * 100)::numeric, 2) AS score
       FROM ${table} a
       JOIN ${table} b ON a.id < b.id
       WHERE a.is_deleted = false AND b.is_deleted = false
         AND similarity(a.${nameCol}, b.${nameCol}) >= 0.4
       ORDER BY score DESC
       LIMIT 50`
    )).rows;

    for (const row of fuzzyRows) {
      if (existing.has(`${row.id_a}|${row.id_b}`)) continue;
      await pool.query(
        `INSERT INTO mdm.match_candidate (entity_type, entity_id_a, entity_id_b, match_score, match_method, match_fields)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [eType, row.id_a, row.id_b, parseFloat(row.score), 'FUZZY', JSON.stringify({ [`${nameCol}_similarity`]: parseFloat(row.score) / 100 })]
      );
      existing.add(`${row.id_a}|${row.id_b}`);
      fuzzyCount++;
    }

    // ============================================
    // STAGE 1: Composite rule-based matching
    // Runs on ALL pairs — if fuzzy already found a pair, composite upgrades it when its score is higher
    // ============================================
    for (let i = 0; i < entities.length; i++) {
      for (let j = i + 1; j < entities.length; j++) {
        const a = entities[i], b = entities[j];
        const alreadyExists = existing.has(`${a.id}|${b.id}`);

        if (eType === 'CUSTOMER') {
          // Cascade: DUNS 100% -> VAT 80% -> Registration No 80% -> Account Name 20% (first concurring rule wins)
          if (a.golden_id && a.golden_id === b.golden_id) continue;
          if (alreadyExists) continue;
          const r = cascadePair({ legal_name: a.name, duns_number: a.duns_number, tax_id: a.tax_id, siren: a.siren },
                                { legal_name: b.name, duns_number: b.duns_number, tax_id: b.tax_id, siren: b.siren });
          if (r.rule === 'NONE') continue;
          await pool.query(
            `INSERT INTO mdm.match_candidate (entity_type, entity_id_a, entity_id_b, match_score, match_method, match_fields)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [eType, a.id, b.id, r.confidence, `CASCADE_${r.rule}`, JSON.stringify(Object.fromEntries(r.evaluations.map(e => [e.rule, e.rule === 'NAME' && e.status !== 'MISSING' ? `${e.status} (${e.similarity})` : e.status])))]
          );
          existing.add(`${a.id}|${b.id}`);
          compositeCount++;
          continue;
        }

        let score = 0;
        const fields: Record<string, number> = {};

        // Name similarity (40% weight)
        const nameSim = trigramSimilarity(a.name, b.name);
        if (nameSim > 0.3) { fields[nameCol] = nameSim; score += nameSim * 0.4; }

        if (eType === 'CUSTOMER') {
          if (a.tax_id && b.tax_id && a.tax_id === b.tax_id) { fields.tax_id = 1.0; score += 0.3; }
          if (a.city && b.city) { const cs = trigramSimilarity(a.city, b.city); if (cs > 0.5) { fields.city = cs; score += cs * 0.15; } }
          if (a.segment && a.segment === b.segment) { fields.segment = 1.0; score += 0.075; }
          if (a.industry_code && a.industry_code === b.industry_code) { fields.industry_code = 1.0; score += 0.075; }
        } else {
          if (a.sku && b.sku) { const ss = trigramSimilarity(a.sku, b.sku); if (ss > 0.5) { fields.sku = ss; score += ss * 0.25; } }
          if (a.ean && b.ean && a.ean === b.ean) { fields.ean = 1.0; score += 0.2; }
          if (a.brand && b.brand && a.brand.toLowerCase() === b.brand.toLowerCase()) { fields.brand = 1.0; score += 0.15; }
        }

        const finalScore = Math.round(score * 10000) / 100;
        if (finalScore >= 60) {
          if (alreadyExists) {
            // Upgrade existing fuzzy candidate if composite score is higher
            await pool.query(
              `UPDATE mdm.match_candidate SET match_score = GREATEST(match_score, $1), match_method = 'COMPOSITE', match_fields = $2
               WHERE entity_type = $3 AND status = 'PENDING'
                 AND ((entity_id_a = $4 AND entity_id_b = $5) OR (entity_id_a = $5 AND entity_id_b = $4))`,
              [finalScore, JSON.stringify(fields), eType, a.id, b.id]
            );
          } else {
            await pool.query(
              `INSERT INTO mdm.match_candidate (entity_type, entity_id_a, entity_id_b, match_score, match_method, match_fields)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [eType, a.id, b.id, finalScore, 'COMPOSITE', JSON.stringify(fields)]
            );
            existing.add(`${a.id}|${b.id}`);
          }
          compositeCount++;
        }
      }
    }

    results.push({ type: eType, stage0_fuzzy: fuzzyCount, stage1_composite: compositeCount });
  }

  res.json({ status: 'complete', results });
}));

// POST /api/matches/enrich — run AI stages (embedding + LLM) on existing pending candidates
router.post('/enrich', asyncHandler(async (req, res) => {
  const types = ['CUSTOMER', 'PRODUCT'];
  const results: { type: string; embedding: number; llm: number }[] = [];

  for (const eType of types) {
    const table = eType === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';
    const nameCol = eType === 'CUSTOMER' ? 'legal_name' : 'name';
    let embeddingCount = 0, llmCount = 0;

    const entities = (await pool.query(
      `SELECT id, ${nameCol} AS name, ${eType === 'CUSTOMER' ? 'tax_id, city, country_code, segment, industry_code, trade_name' : 'sku, ean, brand, manufacturer'} FROM ${table} WHERE is_deleted = false`
    )).rows;

    if (entities.length < 2) continue;

    // Check existing pairs
    const existing = new Set<string>();
    (await pool.query(
      `SELECT entity_id_a, entity_id_b FROM mdm.match_candidate WHERE entity_type = $1 AND status = 'PENDING'`, [eType]
    )).rows.forEach((r: { entity_id_a: string; entity_id_b: string }) => {
      existing.add(`${r.entity_id_a}|${r.entity_id_b}`);
      existing.add(`${r.entity_id_b}|${r.entity_id_a}`);
    });

    // STAGE 2: Cortex Embedding similarity — find NEW matches not caught by fuzzy/composite
    try {
      const descriptions = entities.map(e => {
        if (eType === 'CUSTOMER') return `${e.name} ${e.trade_name || ''} ${e.city || ''} ${e.country_code || ''} ${e.segment || ''}`.trim();
        return `${e.name} ${e.brand || ''} ${e.manufacturer || ''} ${e.sku || ''}`.trim();
      });

      const embeddings: number[][] = [];
      const batchSize = 20;
      for (let b = 0; b < descriptions.length; b += batchSize) {
        const batch = descriptions.slice(b, b + batchSize);
        const selects = batch.map((d, i) => `SNOWFLAKE.CORTEX.EMBED_TEXT_768('e5-base-v2', '${esc(d)}')::ARRAY AS e${b + i}`);
        const rows = await sfQuery(`SELECT ${selects.join(', ')}`);
        if (rows[0]) {
          for (let i = 0; i < batch.length; i++) {
            const val = rows[0][`E${b + i}`] as string;
            embeddings.push(val ? JSON.parse(val) : []);
          }
        }
      }

      for (let i = 0; i < embeddings.length; i++) {
        for (let j = i + 1; j < embeddings.length; j++) {
          if (existing.has(`${entities[i].id}|${entities[j].id}`)) continue;
          if (embeddings[i].length === 0 || embeddings[j].length === 0) continue;
          const sim = cosineSimilarity(embeddings[i], embeddings[j]);
          if (sim >= 0.85) {
            await pool.query(
              `INSERT INTO mdm.match_candidate (entity_type, entity_id_a, entity_id_b, match_score, match_method, match_fields)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [eType, entities[i].id, entities[j].id, Math.round(sim * 10000) / 100, 'EMBEDDING',
                JSON.stringify({ embedding_similarity: Math.round(sim * 100) / 100 })]
            );
            existing.add(`${entities[i].id}|${entities[j].id}`);
            embeddingCount++;
          }
        }
      }
    } catch (e) { console.error('Embedding stage failed:', e); }

    // STAGE 3: LLM Judge — evaluate borderline candidates (60-85% score)
    const borderline = (await pool.query(
      `SELECT id, entity_id_a, entity_id_b, match_score, match_method FROM mdm.match_candidate
       WHERE entity_type = $1 AND status = 'PENDING'
         AND match_method NOT LIKE '%LLM%'
       ORDER BY match_score DESC LIMIT 20`,
      [eType]
    )).rows;

    for (const candidate of borderline) {
      try {
        const eA = entities.find(e => e.id === candidate.entity_id_a);
        const eB = entities.find(e => e.id === candidate.entity_id_b);
        if (!eA || !eB) continue;

        const prompt = `You are an MDM data quality expert. Determine if these two ${eType.toLowerCase()} records represent the SAME real-world entity.

Record A: ${JSON.stringify(eA, null, 2)}
Record B: ${JSON.stringify(eB, null, 2)}

Consider:
- Name variations, abbreviations, translations, rebrandings (e.g., Facebook = Meta)
- Tax IDs, DUNS numbers, SIREN codes as strong signals
- Geographic overlap (same city/country)
- Industry/segment alignment

Respond with ONLY a JSON object:
{"same_entity": true/false, "confidence": 0.0-1.0, "reasoning": "brief explanation"}`;

        const rows = await sfQuery(`SELECT SNOWFLAKE.CORTEX.COMPLETE('claude-sonnet-4-6', '${esc(prompt)}') AS RESULT`);
        const raw = String(rows[0]?.RESULT || '{}');
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const verdict = JSON.parse(jsonMatch[0]) as { same_entity: boolean; confidence: number; reasoning: string };
          const newScore = verdict.same_entity
            ? Math.round(verdict.confidence * 100 * 100) / 100
            : Math.round((1 - verdict.confidence) * 100 * 100) / 100;
          const originalMethod = String(candidate.match_method || 'UNKNOWN');
          const enrichedMethod = `${originalMethod}+LLM`;
          await pool.query(
            `UPDATE mdm.match_candidate SET match_score = $2, match_method = $3, match_fields = match_fields || $4 WHERE id = $1`,
            [candidate.id, newScore, enrichedMethod,
              JSON.stringify({ original_method: originalMethod, original_score: candidate.match_score, llm_confidence: verdict.confidence, llm_same_entity: verdict.same_entity, llm_reasoning: verdict.reasoning })]
          );
          llmCount++;
        }
      } catch (e) { console.error('LLM judge failed:', candidate.id, e); }
    }

    results.push({ type: eType, embedding: embeddingCount, llm: llmCount });
  }

  res.json({ status: 'complete', results });
}));

// POST /api/matches/:id/ai-dedup — run AI (embedding+LLM) on a single candidate
router.post('/:id/ai-dedup', asyncHandler(async (req, res) => {
  const { id } = req.params;
  const candidate = (await pool.query(
    `SELECT id, entity_type, entity_id_a, entity_id_b, match_score, match_method, match_fields FROM mdm.match_candidate WHERE id = $1`,
    [id]
  )).rows[0];
  if (!candidate) return res.status(404).json({ error: 'Candidate not found' });
  if (String(candidate.match_method).includes('LLM')) return res.json({ status: 'already_enriched', candidate });

  const eType = candidate.entity_type;
  const table = eType === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';
  const nameCol = eType === 'CUSTOMER' ? 'legal_name' : 'name';
  const eA = (await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [candidate.entity_id_a])).rows[0];
  const eB = (await pool.query(`SELECT * FROM ${table} WHERE id = $1`, [candidate.entity_id_b])).rows[0];
  if (!eA || !eB) return res.status(404).json({ error: 'Entity not found' });

  // Try embedding similarity first
  let embeddingSim: number | null = null;
  try {
    const descA = eType === 'CUSTOMER'
      ? `${eA.legal_name} ${eA.tax_id || ''} ${eA.city || ''} ${eA.country_code || ''}`
      : `${eA.name} ${eA.sku || ''} ${eA.brand || ''} ${eA.ean || ''}`;
    const descB = eType === 'CUSTOMER'
      ? `${eB.legal_name} ${eB.tax_id || ''} ${eB.city || ''} ${eB.country_code || ''}`
      : `${eB.name} ${eB.sku || ''} ${eB.brand || ''} ${eB.ean || ''}`;
    const rows = await sfQuery(
      `SELECT SNOWFLAKE.CORTEX.EMBED_TEXT_768('e5-base-v2', '${esc(descA)}')::ARRAY AS EA,
              SNOWFLAKE.CORTEX.EMBED_TEXT_768('e5-base-v2', '${esc(descB)}')::ARRAY AS EB`
    );
    if (rows[0]) {
      const vA = JSON.parse(String(rows[0].EA));
      const vB = JSON.parse(String(rows[0].EB));
      embeddingSim = cosineSimilarity(vA, vB);
    }
  } catch (e) { console.error('Embedding failed for candidate', id, e); }

  // LLM Judge
  const prompt = `You are an MDM data quality expert. Determine if these two ${eType.toLowerCase()} records represent the SAME real-world entity.

Record A: ${JSON.stringify(eA, null, 2)}
Record B: ${JSON.stringify(eB, null, 2)}

Consider:
- Name variations, abbreviations, translations, rebrandings (e.g., Facebook = Meta)
- Tax IDs, DUNS numbers, SIREN codes as strong signals
- Geographic overlap (same city/country)
- Industry/segment alignment

Respond with ONLY a JSON object:
{"same_entity": true/false, "confidence": 0.0-1.0, "reasoning": "brief explanation"}`;

  const llmRows = await sfQuery(`SELECT SNOWFLAKE.CORTEX.COMPLETE('claude-sonnet-4-6', '${esc(prompt)}') AS RESULT`);
  const raw = String(llmRows[0]?.RESULT || '{}');
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return res.status(500).json({ error: 'LLM returned no parseable result' });

  const verdict = JSON.parse(jsonMatch[0]) as { same_entity: boolean; confidence: number; reasoning: string };
  const newScore = verdict.same_entity
            ? Math.round(verdict.confidence * 100 * 100) / 100
            : Math.round((1 - verdict.confidence) * 100 * 100) / 100;
  const originalMethod = String(candidate.match_method || 'UNKNOWN');
  const enrichedMethod = `${originalMethod}+LLM`;
  const extraFields: Record<string, unknown> = {
    original_method: originalMethod,
    original_score: candidate.match_score,
    llm_confidence: verdict.confidence,
    llm_same_entity: verdict.same_entity,
    llm_reasoning: verdict.reasoning,
  };
  if (embeddingSim != null) extraFields.embedding_similarity = Math.round(embeddingSim * 100) / 100;

  await pool.query(
    `UPDATE mdm.match_candidate SET match_score = $2, match_method = $3, match_fields = match_fields || $4 WHERE id = $1`,
    [candidate.id, newScore, enrichedMethod, JSON.stringify(extraFields)]
  );

  const updated = (await pool.query(`SELECT * FROM mdm.match_candidate WHERE id = $1`, [id])).rows[0];
  res.json({ status: 'enriched', candidate: updated });
}));

router.delete('/candidates', asyncHandler(async (_req, res) => {
  const result = await pool.query(`DELETE FROM mdm.match_candidate WHERE status = 'PENDING'`);
  res.json({ deleted: result.rowCount });
}));

type Side = 'A' | 'B';

async function loadPair(db: pg.Pool | pg.PoolClient, id: string, lock = false) {
  const m = await db.query(`SELECT * FROM mdm.match_candidate WHERE id = $1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (m.rows.length === 0) return null;
  const match = m.rows[0];
  const table = match.entity_type === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';
  const rows = await db.query(`SELECT * FROM ${table} WHERE id = ANY($1::uuid[])${lock ? ' FOR UPDATE' : ''}`, [[match.entity_id_a, match.entity_id_b]]);
  const a = rows.rows.find(r => r.id === match.entity_id_a);
  const b = rows.rows.find(r => r.id === match.entity_id_b);
  return { match, table, a, b };
}

function defaultSurvivor(a: Record<string, unknown>, b: Record<string, unknown>): Side {
  return (parseFloat(String(a.dq_score)) || 0) >= (parseFloat(String(b.dq_score)) || 0) ? 'A' : 'B';
}

async function requireEditor(req: Request, res: Response): Promise<string | null> {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || '');
  if (appUser.role === 'VIEWER') { res.status(403).json({ error: 'Read-only role' }); return null; }
  return user;
}

// POST /api/matches/:id/preview — the field-by-field outcome of a merge, with the rule behind each value
router.post('/:id/preview', asyncHandler(async (req, res) => {
  const pair = await loadPair(pool, req.params.id);
  if (!pair || !pair.a || !pair.b) { res.status(404).json({ error: 'Not found' }); return; }
  const { survivor_id, field_overrides } = req.body as { survivor_id?: string; field_overrides?: Record<string, Side> };
  const survivor: Side = survivor_id ? (survivor_id === pair.a.id ? 'A' : 'B') : defaultSurvivor(pair.a, pair.b);
  const locks = await loadLocks(pool, pair.match.entity_type, [pair.a.id, pair.b.id]);
  res.json({ survivor, default_survivor: defaultSurvivor(pair.a, pair.b), fields: decide(pair.a, pair.b, survivor, field_overrides, locks), locks });
}));

// GET /api/matches/history — merges, newest first, with whether each one can still be undone
router.get('/history', asyncHandler(async (req, res) => {
  const { entity_type } = req.query;
  const params: unknown[] = [];
  let where = '';
  if (entity_type) { params.push(entity_type); where = 'WHERE h.entity_type = $1'; }
  const hasSnapshots = (await pool.query(
    `SELECT 1 FROM information_schema.columns WHERE table_schema = 'mdm' AND table_name = 'merge_history' AND column_name = 'survivor_before'`)).rows.length > 0;
  const extra = hasSnapshots
    ? 'h.unmerged_by, h.unmerged_at, (h.survivor_before IS NOT NULL) AS reversible'
    : 'NULL AS unmerged_by, NULL AS unmerged_at, false AS reversible';
  const r = await pool.query(
    `SELECT h.id, h.entity_type, h.survivor_id, h.merged_id, h.survivorship, h.merged_by, h.merged_at, ${extra},
            COALESCE(cs.legal_name, ps.name) AS survivor_name, COALESCE(cl.legal_name, pl.name) AS merged_name,
            COALESCE(cs.golden_id, ps.golden_id) AS golden_id,
            COALESCE(cs.source_system, ps.source_system) AS survivor_source, COALESCE(cl.source_system, pl.source_system) AS merged_source
       FROM mdm.merge_history h
       LEFT JOIN mdm.customer cs ON cs.id = h.survivor_id LEFT JOIN mdm.customer cl ON cl.id = h.merged_id
       LEFT JOIN mdm.product  ps ON ps.id = h.survivor_id LEFT JOIN mdm.product  pl ON pl.id = h.merged_id
       ${where} ORDER BY h.merged_at DESC LIMIT 200`, params);
  res.json(r.rows);
}));

// POST /api/matches/history/:id/unmerge — restore both records exactly as they were before the merge
router.post('/history/:id/unmerge', asyncHandler(async (req, res) => {
  const user = await requireEditor(req, res);
  if (!user) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.current_user', $1, true)`, [user]);
    const h = (await client.query('SELECT * FROM mdm.merge_history WHERE id = $1 FOR UPDATE', [req.params.id])).rows[0];
    if (!h) { await client.query('ROLLBACK'); res.status(404).json({ error: 'Not found' }); return; }
    if (h.unmerged_at) { await client.query('ROLLBACK'); res.status(409).json({ error: 'Already unmerged' }); return; }
    if (!h.survivor_before || !h.loser_before) { await client.query('ROLLBACK'); res.status(409).json({ error: 'Merged before snapshots were recorded; cannot be undone' }); return; }
    const later = await client.query(
      `SELECT 1 FROM mdm.merge_history WHERE id > $1 AND unmerged_at IS NULL
         AND (survivor_id IN ($2, $3) OR merged_id IN ($2, $3)) LIMIT 1`,
      [h.id, h.survivor_id, h.merged_id]);
    if (later.rows.length) { await client.query('ROLLBACK'); res.status(409).json({ error: 'A later merge involves these records; undo it first' }); return; }

    const table = h.entity_type === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';
    for (const snap of [h.survivor_before, h.loser_before] as Record<string, unknown>[]) {
      const cols = Object.keys(snap).filter(c => !['id', 'created_at', 'created_by', 'updated_at', 'updated_by'].includes(c) && /^[a-z_][a-z0-9_]*$/.test(c));
      const list = cols.map(c => `"${c}"`).join(', ');
      await client.query(
        `UPDATE ${table} t SET (${list}) = (SELECT ${list} FROM jsonb_populate_record(NULL::${table}, $2::jsonb)) WHERE t.id = $1`,
        [snap.id, JSON.stringify(snap)]);
      await client.query(`UPDATE ${table} SET updated_by = $2 WHERE id = $1`, [snap.id, user]);
    }
    await client.query('UPDATE mdm.merge_history SET unmerged_by = $2, unmerged_at = NOW() WHERE id = $1', [h.id, user]);
    if (h.match_candidate_id) {
      await client.query(`UPDATE mdm.match_candidate SET status = 'PENDING', reviewed_by = NULL, reviewed_at = NULL WHERE id = $1`, [h.match_candidate_id]);
    }
    await client.query('COMMIT');
    res.json({ status: 'UNMERGED', survivor_id: h.survivor_id, restored_id: h.merged_id });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}));

router.put('/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { status, survivor_id, field_overrides } = req.body as {
    status: string;
    survivor_id?: string;
    field_overrides?: Record<string, Side>;
  };

  if (status === 'REJECTED') {
    const result = await pool.query(
      'UPDATE mdm.match_candidate SET status = $2, reviewed_by = $3, reviewed_at = NOW() WHERE id = $1 RETURNING *',
      [req.params.id, 'REJECTED', user]
    );
    if (result.rows.length === 0) { res.status(404).json({ error: 'Not found' }); return; }
    res.json(result.rows[0]);
    return;
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT set_config('app.current_user', $1, true)`, [user || '']);
    const pair = await loadPair(client, req.params.id, true);
    if (!pair) { await client.query('ROLLBACK'); res.status(404).json({ error: 'Not found' }); return; }
    const { match, table, a, b } = pair;
    if (match.status !== 'PENDING') { await client.query('ROLLBACK'); res.status(409).json({ error: `Match already ${match.status}` }); return; }
    if (!a || !b || a.is_deleted || b.is_deleted) { await client.query('ROLLBACK'); res.status(400).json({ error: 'One or both entities no longer exist' }); return; }

    const entityType = match.entity_type;
    const nameCol = entityType === 'CUSTOMER' ? 'legal_name' : 'name';
    const side: Side = survivor_id ? (survivor_id === a.id ? 'A' : 'B') : defaultSurvivor(a, b);
    const survivor = side === 'A' ? a : b;
    const loser = side === 'A' ? b : a;

    const locks = await loadLocks(client, entityType, [a.id, b.id]);
    const decisions = decide(a, b, side, field_overrides, locks);

    const updates: string[] = [];
    const updateParams: unknown[] = [survivor.id];
    const survivorship: Record<string, { source: string; value: unknown; from: string | null }> = {};
    for (const [key, d] of Object.entries(decisions)) {
      if (d.rule === 'empty') continue;
      survivorship[key] = { source: d.rule, value: d.value, from: d.from === side ? 'survivor' : 'merged' };
      if (d.from !== side) { updateParams.push(d.value); updates.push(`"${key}" = $${updateParams.length}`); }
    }

    const goldenId = survivor.golden_id || loser.golden_id
      || (entityType === 'CUSTOMER'
        ? (await client.query('SELECT mdm.fn_next_golden_id() AS g')).rows[0].g
        : `GP-${String(Date.now()).slice(-6)}`);
    const mergedAttrs = { ...(loser.extended_attrs || {}), ...(survivor.extended_attrs || {}) };
    updateParams.push(goldenId); updates.push(`golden_id = $${updateParams.length}`);
    updateParams.push(JSON.stringify(mergedAttrs)); updates.push(`extended_attrs = $${updateParams.length}`);
    updateParams.push(user); updates.push(`updated_by = $${updateParams.length}`);

    await client.query(`UPDATE ${table} SET ${updates.join(', ')} WHERE id = $1`, updateParams);
    await client.query(`UPDATE ${table} SET is_deleted = true, golden_id = $2, updated_by = $3 WHERE id = $1`, [loser.id, goldenId, user]);

    const hasSnapshots = (await client.query(
      `SELECT 1 FROM information_schema.columns WHERE table_schema = 'mdm' AND table_name = 'merge_history' AND column_name = 'survivor_before'`)).rows.length > 0;
    let historyId: number | null = null;
    if (hasSnapshots) {
      historyId = (await client.query(
        `INSERT INTO mdm.merge_history (entity_type, survivor_id, merged_id, survivorship, merged_by, match_candidate_id, survivor_before, loser_before)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
        [entityType, survivor.id, loser.id, JSON.stringify(survivorship), user, match.id, JSON.stringify(survivor), JSON.stringify(loser)])).rows[0].id;
    } else {
      await client.query(
        'INSERT INTO mdm.merge_history (entity_type, survivor_id, merged_id, survivorship, merged_by) VALUES ($1, $2, $3, $4, $5)',
        [entityType, survivor.id, loser.id, JSON.stringify(survivorship), user]);
    }

    await client.query(`UPDATE mdm.match_candidate SET status = 'MERGED', reviewed_by = $2, reviewed_at = NOW() WHERE id = $1`, [match.id, user]);
    // Other pending candidates pointing at the merged (deleted) record are now moot
    await client.query(
      `UPDATE mdm.match_candidate SET status = 'AUTO_REJECTED', reviewed_by = $2, reviewed_at = NOW()
       WHERE status = 'PENDING' AND (entity_id_a = $1 OR entity_id_b = $1)`,
      [loser.id, user]);
    await client.query('COMMIT');

    res.json({
      status: 'MERGED',
      survivor_id: survivor.id,
      survivor_name: survivor[nameCol],
      loser_id: loser.id,
      loser_name: loser[nameCol],
      golden_id: goldenId,
      fields_enriched: Object.values(decisions).filter(d => d.rule !== 'empty' && d.from !== side).length,
      locked_kept: Object.values(decisions).filter(d => d.rule === 'locked').length,
      reversible: hasSnapshots,
      history_id: historyId,
    });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}));

// --- Utility functions ---

function trigramSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const al = a.toLowerCase().trim(), bl = b.toLowerCase().trim();
  if (al === bl) return 1;
  const triA = trigrams(al), triB = trigrams(bl);
  const intersection = triA.filter(t => triB.includes(t)).length;
  const union = new Set([...triA, ...triB]).size;
  return union === 0 ? 0 : intersection / union;
}

function trigrams(s: string): string[] {
  const padded = `  ${s} `;
  const result: string[] = [];
  for (let i = 0; i < padded.length - 2; i++) result.push(padded.slice(i, i + 3));
  return result;
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0, magA = 0, magB = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; magA += a[i] * a[i]; magB += b[i] * b[i]; }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom === 0 ? 0 : dot / denom;
}

export default router;
