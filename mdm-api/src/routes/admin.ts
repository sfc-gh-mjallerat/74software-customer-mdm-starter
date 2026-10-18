import { Router } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import pool, { getAppUser } from '../db.js';
import { asyncHandler } from '../asyncHandler.js';

const router = Router();
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Same lookup strategy as config.ts: works locally and in the App Runtime bundle
function resetScriptPath(): string {
  const candidates = [
    path.resolve(__dirname, '..', '..', '..', 'postgres', '005_demo_reset.sql'),
    path.resolve(process.cwd(), 'postgres', '005_demo_reset.sql'),
    path.resolve(process.cwd(), '..', 'postgres', '005_demo_reset.sql'),
  ];
  const found = candidates.find(p => fs.existsSync(p));
  if (!found) throw new Error('postgres/005_demo_reset.sql not found');
  return found;
}

// POST /api/admin/reset — restore the demo data set (MDM Admin only)
router.post('/reset', asyncHandler(async (req, res) => {
  const user = req.headers['x-mdm-user'] as string;
  const appUser = await getAppUser(user || 'anonymous');
  if (appUser.role !== 'ADMIN') { res.status(403).json({ error: 'Only the MDM Admin can reset the demo' }); return; }
  await pool.query(fs.readFileSync(resetScriptPath(), 'utf8'));
  res.json({ status: 'reset' });
}));

export default router;
