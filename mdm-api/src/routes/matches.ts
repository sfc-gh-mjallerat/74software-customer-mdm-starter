import { Router } from 'express';
import pool from '../db.js';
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

router.put('/:id', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const { status, survivor_id, field_overrides } = req.body as {
    status: string;
    survivor_id?: string;
    field_overrides?: Record<string, 'A' | 'B'>;
  };

  const matchResult = await pool.query('SELECT * FROM mdm.match_candidate WHERE id = $1', [req.params.id]);
  if (matchResult.rows.length === 0) { res.status(404).json({ error: 'Not found' }); return; }
  const match = matchResult.rows[0];

  if (status === 'REJECTED') {
    const result = await pool.query(
      'UPDATE mdm.match_candidate SET status = $2, reviewed_by = $3, reviewed_at = NOW() WHERE id = $1 RETURNING *',
      [req.params.id, 'REJECTED', user]
    );
    res.json(result.rows[0]);
    return;
  }

  const entityType = match.entity_type;
  const table = entityType === 'CUSTOMER' ? 'mdm.customer' : 'mdm.product';
  const nameCol = entityType === 'CUSTOMER' ? 'legal_name' : 'name';

  const [entityA, entityB] = await Promise.all([
    pool.query(`SELECT * FROM ${table} WHERE id = $1`, [match.entity_id_a]),
    pool.query(`SELECT * FROM ${table} WHERE id = $1`, [match.entity_id_b]),
  ]);

  if (entityA.rows.length === 0 || entityB.rows.length === 0) {
    res.status(400).json({ error: 'One or both entities no longer exist' });
    return;
  }

  const a = entityA.rows[0];
  const b = entityB.rows[0];

  // Survivor selection: user override > DQ score > entity A as fallback
  let survivor, loser;
  if (survivor_id) {
    survivor = survivor_id === a.id ? a : b;
    loser = survivor_id === a.id ? b : a;
  } else {
    const aScore = parseFloat(a.dq_score) || 0;
    const bScore = parseFloat(b.dq_score) || 0;
    survivor = aScore >= bScore ? a : b;
    loser = aScore >= bScore ? b : a;
  }

  const skipFields = new Set(['id', 'golden_id', 'created_by', 'created_at', 'updated_by', 'updated_at', 'is_deleted', 'hierarchy_path', 'hierarchy_level', 'last_dq_check', 'dnb_enriched', 'dnb_enriched_at']);
  const survivorship: Record<string, { source: string; value: unknown }> = {};
  const updates: string[] = [];
  const updateParams: unknown[] = [survivor.id];
  let paramIdx = 2;

  for (const [key, sVal] of Object.entries(survivor)) {
    if (skipFields.has(key)) continue;
    const lVal = loser[key];
    // User override: if field_overrides says pick from the other entity
    const survivorIsA = survivor.id === a.id;
    const override = field_overrides?.[key];
    const useLoserValue = override ? (survivorIsA ? override === 'B' : override === 'A') : false;

    if (useLoserValue && lVal != null && lVal !== '') {
      updates.push(`${key} = $${paramIdx}`);
      updateParams.push(lVal);
      paramIdx++;
      survivorship[key] = { source: 'override', value: lVal };
    } else if ((sVal === null || sVal === '' || sVal === undefined) && lVal != null && lVal !== '') {
      updates.push(`${key} = $${paramIdx}`);
      updateParams.push(lVal);
      paramIdx++;
      survivorship[key] = { source: 'fill', value: lVal };
    } else if (sVal != null) {
      survivorship[key] = { source: 'survivor', value: sVal };
    }
  }

  const mergedAttrs = { ...(loser.extended_attrs || {}), ...(survivor.extended_attrs || {}) };

  await pool.query('BEGIN');

  const goldenId = survivor.golden_id || loser.golden_id
    || (entityType === 'CUSTOMER'
      ? (await pool.query('SELECT mdm.fn_next_golden_id() AS g')).rows[0].g
      : `GP-${String(Date.now()).slice(-6)}`);
  const goldenUpdate = `golden_id = $${paramIdx}`;
  updateParams.push(goldenId); paramIdx++;
  const attrsUpdate = `extended_attrs = $${paramIdx}`;
  updateParams.push(JSON.stringify(mergedAttrs)); paramIdx++;
  const updatedByUpdate = `updated_by = $${paramIdx}`;
  updateParams.push(user); paramIdx++;

  const allUpdates = [...updates, goldenUpdate, attrsUpdate, updatedByUpdate].join(', ');
  await pool.query(`UPDATE ${table} SET ${allUpdates} WHERE id = $1`, updateParams);

  await pool.query(
    `UPDATE ${table} SET is_deleted = true, golden_id = $2, updated_by = $3 WHERE id = $1`,
    [loser.id, goldenId, user]
  );

  await pool.query(
    'INSERT INTO mdm.merge_history (entity_type, survivor_id, merged_id, survivorship, merged_by) VALUES ($1, $2, $3, $4, $5)',
    [entityType, survivor.id, loser.id, JSON.stringify(survivorship), user]
  );

  await pool.query(
    'UPDATE mdm.match_candidate SET status = $2, reviewed_by = $3, reviewed_at = NOW() WHERE id = $1',
    [req.params.id, 'MERGED', user]
  );

  // Clean up other PENDING candidates that reference the merged (deleted) entity
  await pool.query(
    `UPDATE mdm.match_candidate SET status = 'AUTO_REJECTED', reviewed_by = $2, reviewed_at = NOW()
     WHERE status = 'PENDING' AND (entity_id_a = $1 OR entity_id_b = $1)`,
    [loser.id, user]
  );

  await pool.query('COMMIT');

  res.json({
    status: 'MERGED',
    survivor_id: survivor.id,
    survivor_name: survivor[nameCol],
    loser_id: loser.id,
    loser_name: loser[nameCol],
    golden_id: goldenId,
    fields_enriched: updates.length,
  });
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
