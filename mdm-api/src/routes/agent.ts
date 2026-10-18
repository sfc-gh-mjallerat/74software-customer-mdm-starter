import { Router } from 'express';
import { loadConfig } from '../config.js';
import { isSpcs, restAuth } from '../snowflake.js';

const router = Router();

const CORTEX_API_HOST = process.env.CORTEX_API_HOST || '';
const CORTEX_PAT_USER = process.env.CORTEX_PAT_USER || '';
const CORTEX_PAT_SECRET = process.env.CORTEX_PAT_SECRET || '';
const CORTEX_AGENT = process.env.CORTEX_AGENT || loadConfig().snowflake.agent;

// POST /api/agent/chat — proxy to Cortex Agent REST API
router.post('/chat', async (req, res) => {
  if (!isSpcs && (!CORTEX_API_HOST || !CORTEX_PAT_SECRET)) {
    return res.status(503).json({ error: 'Cortex Agent not configured' });
  }

  const { messages } = req.body;
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array required' });
  }

  const [db, schema, agent] = CORTEX_AGENT.split('.');
  const spcsAuth = isSpcs ? await restAuth() : null;
  const url = `https://${spcsAuth?.host || CORTEX_API_HOST}/api/v2/databases/${db}/schemas/${schema}/cortex-agents/${agent}:run`;

  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: spcsAuth
        ? { 'Content-Type': 'application/json', ...spcsAuth.headers }
        : {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${CORTEX_PAT_SECRET}`,
            'X-Snowflake-Authorization-Token-Type': 'PROGRAMMATIC_ACCESS_TOKEN',
            'X-Snowflake-User': CORTEX_PAT_USER,
          },
      body: JSON.stringify({ messages }),
    });

    if (!response.ok) {
      const text = await response.text();
      return res.status(response.status).json({ error: text });
    }

    // Stream the response (Agent API returns SSE)
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const reader = response.body?.getReader();
    if (!reader) {
      return res.status(500).json({ error: 'No response body' });
    }

    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      res.write(decoder.decode(value, { stream: true }));
    }
    res.end();
  } catch (err) {
    console.error('Cortex Agent error:', err);
    res.status(500).json({ error: 'Failed to reach Cortex Agent' });
  }
});

export default router;
