import express, { type Request, type Response, type NextFunction } from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import customersRouter from './routes/customers.js';
import productsRouter from './routes/products.js';
import workflowsRouter from './routes/workflows.js';
import auditRouter from './routes/audit.js';
import dqRouter from './routes/dq.js';
import statsRouter from './routes/stats.js';
import matchesRouter from './routes/matches.js';
import agentRouter from './routes/agent.js';
import aiRouter from './routes/ai.js';
import hierarchyRouter from './routes/hierarchy.js';
import analystRouter from './routes/analyst.js';
import authRouter from './routes/auth.js';
import goldenRouter from './routes/golden.js';
import axwayRouter from './routes/axway.js';
import adminRouter from './routes/admin.js';
import delphaRouter from './routes/delpha.js';
import locksRouter from './routes/locks.js';
import { loadConfig } from './config.js';
import { runStartupMigrations } from './migrate.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const demoConfig = loadConfig();

if (process.env.DEMO_MODE !== 'true') {
  throw new Error('This starter only supports demo personas. Set DEMO_MODE=true for an isolated synthetic-data sandbox. Implement trusted identity before production use.');
}

const app = express();
// In Snowflake App Runtime (token file present) listen on all interfaces; HOSTNAME is the container name there.
const inContainer = fs.existsSync('/snowflake/session/token');
const PORT = parseInt(process.env.PORT || (inContainer ? '3000' : '3001'));
const HOSTNAME = inContainer ? '0.0.0.0' : (process.env.HOSTNAME || 'localhost');

app.use(cors({ origin: process.env.UI_ORIGIN || 'http://localhost:3000' }));
app.use(express.json());

// Demo persona selection is NOT authentication. Only configured synthetic users are accepted.
app.use((req, res, next) => {
  const user = req.headers['x-mdm-user'] || demoConfig.defaultUser;
  if (typeof user !== 'string' || !demoConfig.users.some(persona => persona.email === user)) {
    res.status(403).json({ error: 'Unknown demo persona' });
    return;
  }
  req.headers['x-mdm-user'] = user;
  next();
});

// API routes
app.use('/api/customers', customersRouter);
app.use('/api/products', productsRouter);
app.use('/api/workflows', workflowsRouter);
app.use('/api/audit', auditRouter);
app.use('/api/dq', dqRouter);
app.use('/api/stats', statsRouter);
app.use('/api/matches', matchesRouter);
app.use('/api/agent', agentRouter);
app.use('/api/ai', aiRouter);
app.use('/api/hierarchy', hierarchyRouter);
app.use('/api/analyst', analystRouter);
app.use('/api/auth', authRouter);
app.use('/api/golden', goldenRouter);
app.use('/api/axway', axwayRouter);
app.use('/api/delpha', delphaRouter);
app.use('/api/locks', locksRouter);
if (process.env.ALLOW_DEMO_RESET === 'true') app.use('/api/admin', adminRouter);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString(), mode: process.env.NODE_ENV || 'development', demo: demoConfig.id });
});

// Serve demo config to frontend (branding, palette, users, hierarchy roots, notifications)
app.get('/api/config', (_req, res) => {
  const { id, name, fullName, tagline, industry, logo, palette, darkBackground, lightBackground,
    users, defaultUser, hierarchyRoots, notifications, imageCdn, llmContext } = demoConfig;
  res.json({ id, name, fullName, tagline, industry, logo, palette, darkBackground, lightBackground,
    users: users.map(u => ({ email: u.email, display_name: u.display_name, role: u.role, country_scope: u.country_scope, approval_role: u.approval_role ?? null })),
    defaultUser, hierarchyRoots, notifications, imageCdn, llmContext });
});

// Global error handler — translates Postgres errors into clean HTTP responses
app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const pgErr = err as { code?: string; detail?: string; constraint?: string; message?: string; column?: string; table?: string };
  const code = pgErr.code || '';
  const detail = pgErr.detail || pgErr.message || 'Unknown error';
  const constraint = pgErr.constraint || '';

  // Postgres error code mapping
  if (code === '23505') {
    // unique_violation
    res.status(409).json({ error: 'Duplicate record', detail, constraint, pg_code: code });
  } else if (code === '23503') {
    // foreign_key_violation
    res.status(409).json({ error: 'Foreign key violation — referenced record does not exist', detail, constraint, pg_code: code });
  } else if (code === '23502') {
    // not_null_violation
    res.status(400).json({ error: `Required field missing: ${pgErr.column || 'unknown'}`, detail, pg_code: code });
  } else if (code === '23514') {
    // check_violation
    res.status(400).json({ error: 'Check constraint violated', detail, constraint, pg_code: code });
  } else if (code === '22001') {
    // string_data_right_truncation — value too long
    res.status(400).json({ error: 'Value too long for column', detail, pg_code: code });
  } else if (code === '23000') {
    // integrity_constraint_violation (generic)
    res.status(409).json({ error: 'Integrity constraint violated', detail, pg_code: code });
  } else if (code.startsWith('22')) {
    // data exception class
    res.status(400).json({ error: 'Invalid data', detail, pg_code: code });
  } else {
    console.error('Unhandled API error:', err);
    res.status(500).json({ error: 'Internal server error', detail: String(detail) });
  }
});

// Serve React static build (production / SPCS)
const publicDir = path.join(__dirname, '..', 'public');
app.use(express.static(publicDir));
app.get('*', (_req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(PORT, HOSTNAME, () => {
  console.log(`${demoConfig.name} MDM running on http://${HOSTNAME}:${PORT}`);
  runStartupMigrations();
});
