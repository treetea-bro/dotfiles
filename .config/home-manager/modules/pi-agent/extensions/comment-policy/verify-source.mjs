import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function verifyPro(root, ifInstalled = false) {
  if (ifInstalled && !existsSync(root)) return false;
  const manifest = JSON.parse(readFileSync(new URL('./pro-source.json', import.meta.url), 'utf8'));
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (pkg.name !== manifest.name || pkg.version !== manifest.version) throw new Error(`Comment Policy requires ${manifest.name}@${manifest.version}`);
  for (const [file, expected] of Object.entries(manifest.sha256)) {
    const actual = createHash('sha256').update(readFileSync(join(root, file))).digest('hex');
    if (actual !== expected) throw new Error(`Comment Policy: unsupported Pro source: ${file}`);
  }
  return true;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[2];
  if (!root) throw new Error('Usage: node verify-source.mjs PRO_ROOT [--if-installed]');
  console.log(verifyPro(root, process.argv.includes('--if-installed')) ? 'Comment Policy: Pro 7.2.1 source verified (no patch applied).' : 'Comment Policy: Pro not installed; skipped.');
}
