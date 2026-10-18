import { Router } from 'express';
import { asyncHandler } from '../asyncHandler.js';
import { sfQuery } from '../snowflake.js';
import { loadConfig } from '../config.js';

const router = Router();

function esc(s: string): string { return s.replace(/'/g, "''").replace(/\\/g, '\\\\'); }

// POST /api/ai/translate
router.post('/translate', asyncHandler(async (req, res) => {
  const { text, from_lang, to_lang } = req.body;
  if (!text || !to_lang) { res.status(400).json({ error: 'text and to_lang required' }); return; }
  const from = from_lang ? `'${esc(from_lang)}'` : `''`;
  const sql = `SELECT SNOWFLAKE.CORTEX.TRANSLATE('${esc(text)}', ${from}, '${esc(to_lang)}') AS RESULT`;
  const rows = await sfQuery(sql);
  res.json({ translated: rows[0]?.RESULT || '' });
}));

// POST /api/ai/translate-batch — translate multiple fields at once
router.post('/translate-batch', asyncHandler(async (req, res) => {
  const { fields, from_lang, to_lang } = req.body;
  if (!fields || !to_lang) { res.status(400).json({ error: 'fields and to_lang required' }); return; }
  const from = from_lang ? `'${esc(from_lang)}'` : `''`;
  const selects = Object.entries(fields as Record<string, string>)
    .filter(([, v]) => v && v.trim())
    .map(([k, v]) => `SNOWFLAKE.CORTEX.TRANSLATE('${esc(v)}', ${from}, '${esc(to_lang)}') AS "${k}"`);
  if (selects.length === 0) { res.json({ translations: {} }); return; }
  const rows = await sfQuery(`SELECT ${selects.join(', ')}`);
  res.json({ translations: rows[0] || {} });
}));

// POST /api/ai/complete — autocomplete / suggest
router.post('/complete', asyncHandler(async (req, res) => {
  const { prompt, model } = req.body;
  if (!prompt) { res.status(400).json({ error: 'prompt required' }); return; }
  const m = model || 'claude-sonnet-4-6';
  const sql = `SELECT SNOWFLAKE.CORTEX.COMPLETE('${esc(m)}', '${esc(prompt)}') AS RESULT`;
  const rows = await sfQuery(sql);
  res.json({ completion: rows[0]?.RESULT || '' });
}));

// POST /api/ai/remediate — suggest corrections and fill missing fields for entity data
router.post('/remediate', asyncHandler(async (req, res) => {
  const { entity_type, entity_data, issues } = req.body;
  if (!entity_data) { res.status(400).json({ error: 'entity_data required' }); return; }

  const entityLabel = entity_type || 'CUSTOMER';
  const data = entity_data as Record<string, unknown>;

  // Build list of empty fields to guide the LLM
  const skipFields = new Set(['id', 'golden_id', 'source_system', 'source_id', 'created_at', 'created_by', 'updated_at', 'updated_by', 'is_deleted', 'hierarchy_path', 'hierarchy_level', 'last_dq_check', 'dnb_enriched', 'dnb_enriched_at', 'extended_attrs', 'completeness', 'dq_score', 'lifecycle_stage', 'parent_id', 'address_line2', 'state_province',
    // Legal identifiers drive the matching cascade: never let the LLM guess them
    'tax_id', 'duns_number', 'siren', 'siret']);
  const emptyFields: string[] = [];
  const presentFields: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    if (skipFields.has(k)) continue;
    if (v === null || v === '' || v === undefined) {
      emptyFields.push(k);
    } else {
      presentFields[k] = v;
    }
  }

  const prompt = `You are an MDM data steward AI for ${loadConfig().llmContext}.
Your task is to FILL IN missing fields and FIX incorrect fields for this ${entityLabel} record.

KNOWN DATA:
${JSON.stringify(presentFields, null, 2)}

EMPTY FIELDS THAT NEED VALUES:
${emptyFields.map(f => `- ${f}`).join('\n')}
${issues ? `\nKnown issues:\n${issues}` : ''}

INSTRUCTIONS:
1. For each empty field listed above, provide the correct value using your knowledge of this company/product.
   - For well-known companies: fill headquarters address, phone, email, website, tax ID, DUNS, industry codes, trade names, segment.
   - For products: fill EAN, descriptions, weight, hazardous status, ESG rating if known.
2. Also fix any formatting issues in existing fields (proper case, international phone format +XX ..., etc).
3. Use these conventions:
   - Phone: international format like +34 900 100 100
   - Email: generic corporate contact like info@domain.com or contact@domain.com
   - Website: https://www.domain.com
   - Industry codes: use NACE/ISIC codes
   - Segment: one of OFFICE, INDUSTRIAL, HEALTHCARE, EDUCATION, GOVERNMENT, OTHER
   - SIREN: 9-digit French company ID (only for French companies)
   - SIRET: 14-digit French establishment ID (only for French companies)
4. Do NOT include id, source_system, source_id, golden_id, lifecycle_stage, or any timestamp fields.
5. Return ONLY a valid JSON object with the field names as keys. Include ALL empty fields you can fill plus any corrections to existing fields.
6. If you cannot determine a value with reasonable confidence, omit that field.
7. Return ONLY the JSON object — no markdown fences, no explanation, no comments.`;

  const sql = `SELECT SNOWFLAKE.CORTEX.COMPLETE('claude-sonnet-4-6', '${esc(prompt)}') AS RESULT`;
  const rows = await sfQuery(sql);
  const raw = String(rows[0]?.RESULT || '{}');

  let suggestions: Record<string, unknown> = {};
  try {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (jsonMatch) suggestions = JSON.parse(jsonMatch[0]);
  } catch { suggestions = { _raw: raw }; }

  // Filter out fields that shouldn't be suggested
  for (const key of skipFields) delete suggestions[key];

  res.json({ suggestions });
}));

export default router;
