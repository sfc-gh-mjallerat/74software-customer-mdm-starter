import { Router } from 'express';
import { asyncHandler } from '../asyncHandler.js';
import { sfQuery, getSnowflakeRole, restAuth } from '../snowflake.js';
import { loadConfig } from '../config.js';

const router = Router();

const SEMANTIC_VIEW = loadConfig().snowflake.semanticView;

router.post('/message', asyncHandler(async (req, res) => {
  const { messages } = req.body;
  if (!messages || !Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: 'messages array required' });
    return;
  }

  // Resolve the caller's Snowflake role from the UI user
  const mdmUser = req.headers['x-mdm-user'] as string || '';
  const sfRole = getSnowflakeRole(mdmUser);

  const { host, headers: authHeaders } = await restAuth();

  // Call Cortex Analyst REST API
  const analystRes = await fetch(`https://${host}/api/v2/cortex/analyst/message`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({ messages, semantic_view: SEMANTIC_VIEW }),
  });

  if (!analystRes.ok) {
    const errText = await analystRes.text();
    console.error('Cortex Analyst error:', analystRes.status, errText);
    res.status(analystRes.status).json({ error: `Cortex Analyst error: ${analystRes.status}`, detail: errText });
    return;
  }

  const analystBody = await analystRes.json() as {
    message?: { content: { type: string; statement?: string; text?: string; suggestions?: string[]; results?: unknown; error?: string }[] };
    request_id?: string;
  };

  // Execute generated SQL under the caller's Snowflake role (RAP enforced)
  if (analystBody.message?.content) {
    for (const block of analystBody.message.content) {
      if (block.type === 'sql' && block.statement) {
        try {
          const rows = await sfQuery(block.statement, sfRole);
          block.results = rows.slice(0, 200);
        } catch (e: unknown) {
          block.error = e instanceof Error ? e.message : String(e);
        }
      }
    }
  }

  // Include the effective role in the response for UI display
  (analystBody as Record<string, unknown>).effective_role = sfRole;

  res.json(analystBody);
}));

export default router;
