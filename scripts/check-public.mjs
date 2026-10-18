import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const excluded = new Set(['node_modules', '.git', 'dist', 'coverage', '.snowflake']);
const findings = [];
let inspected = 0;
const rules = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,})/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['credential URL', /(?:postgres(?:ql)?|https?):\/\/[^\s/:]+:[^\s/@]+@/],
  ['personal environment', /mjallerat|manon\.jallerat|\/Users\//i],
  ['private email', /[A-Z0-9._%+-]+@(?:snowflake|74software)\.com/i],
  ['assigned secret', /\b(?:password|token|api_key)\s*[:=]\s*['"][A-Za-z0-9+/=_-]{12,}['"]/i],
];
function visit(folder) {
  for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
    if (excluded.has(entry.name)) continue;
    const file = path.join(folder, entry.name);
    const relative = path.relative(root, file);
    if (relative === 'mdm-api/public') continue;
    if (entry.isSymbolicLink()) { findings.push([relative, 'symlink']); continue; }
    if (entry.isDirectory()) { visit(file); continue; }
    if (entry.name.startsWith('.env') && entry.name !== '.env.example') {
      findings.push([relative, 'local environment file: must remain untracked']); continue;
    }
    if (/\.(pem|key|p8|p12|ipynb|log|zip|tgz)$/.test(entry.name)) findings.push([relative, 'excluded file type']);
    if (relative === 'scripts/check-public.mjs') continue;
    const text = fs.readFileSync(file, 'utf8');
    inspected++;
    for (const [label, pattern] of rules) if (pattern.test(text)) findings.push([relative, label]);
  }
}
visit(root);
for (const [file, label] of findings) console.error(`${file}: ${label}`);
console.log(`Inspected ${inspected} files; ${findings.length} review finding(s). Matched values are never printed.`);
console.log('This heuristic scan is not a guarantee: also review the complete staged file list and diff before publishing.');
process.exitCode = findings.length ? 1 : 0;
