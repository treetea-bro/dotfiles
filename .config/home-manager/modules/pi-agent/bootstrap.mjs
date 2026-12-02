import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const [root, verifyPro, applyRtk] = process.argv.slice(2);
if (!root || !verifyPro || !applyRtk) throw new Error('Usage: bootstrap.mjs <npm-root> <verify-source.mjs> <apply.mjs>');
const packages = [['pi-hashline-edit-pro', '7.2.1'], ['pi-rtk-optimizer', '0.9.0']];
const runNode = (script, args = [], env = process.env) => execFileSync(process.execPath, [script, ...args], { env, stdio: 'inherit' });
const rtkEnv = { ...process.env, RTK_ROOT: join(root, 'node_modules/pi-rtk-optimizer') };
const missing = [];
for (const [name, version] of packages) {
  const manifest = join(root, 'node_modules', name, 'package.json');
  if (!existsSync(manifest)) { missing.push(`${name}@${version}`); continue; }
  const installed = JSON.parse(readFileSync(manifest, 'utf8')).version;
  if (installed !== version) throw new Error(`Refusing to replace ${name}@${installed}; expected ${version}. Reinstall the declared version explicitly.`);
}
if (existsSync(join(root, 'node_modules/pi-hashline-edit-pro/package.json'))) runNode(verifyPro, [join(root, 'node_modules/pi-hashline-edit-pro')]);
if (existsSync(join(root, 'node_modules/pi-rtk-optimizer/package.json'))) runNode(applyRtk, ['--check'], rtkEnv);
if (missing.length) {
  mkdirSync(root, { recursive: true });
  const manifest = join(root, 'package.json');
  if (!existsSync(manifest)) writeFileSync(manifest, JSON.stringify({ private: true, name: 'pi-agent-packages' }) + '\n', { flag: 'wx' });
  execFileSync(process.env.NPM_BIN ?? 'npm', ['install', ...missing, '--prefix', realpathSync(root), '--save-exact', '--ignore-scripts', '--legacy-peer-deps', '--no-audit', '--no-fund'], { stdio: 'inherit' });
}
runNode(verifyPro, [join(root, 'node_modules/pi-hashline-edit-pro')]);
runNode(applyRtk, [], rtkEnv);
