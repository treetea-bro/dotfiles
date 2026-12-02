import { execFileSync } from 'node:child_process';
import { realpathSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { tmpdir, homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pi = realpathSync(execFileSync('which', ['pi'], { encoding: 'utf8' }).trim());
const piRoot = process.env.PI_PACKAGE_DIR ?? resolve(dirname(pi), '../lib/node_modules/pi-monorepo');
const { createJiti } = createRequire(import.meta.url)(process.env.PI_JITI_PATH ?? join(piRoot, 'node_modules/jiti'));
const pro = process.env.PRO_ROOT ?? join(homedir(), '.pi/agent/npm/node_modules/pi-hashline-edit-pro');
const ast = process.env.AST_GREP ?? execFileSync('nix', ['build', '--no-link', '--print-out-paths', '--impure', '--expr', 'let f = builtins.getFlake (toString ./.); in (import f.inputs.nixpkgs { system = builtins.currentSystem; }).ast-grep'], { encoding: 'utf8' }).trim() + '/bin/ast-grep';
const staged = mkdtempSync(join(tmpdir(), 'comment-policy-test-'));
for (const file of ['index.ts', 'pro-adapter.ts', 'policy.ts', 'verify-source.mjs', 'pro-source.json']) {
  const content = readFileSync(join(here, file), 'utf8').replaceAll('@pro-root@', pro).replaceAll('@ast-grep@', ast).replaceAll('@rtk-root@', join(dirname(pro), 'pi-rtk-optimizer'));
  writeFileSync(join(staged, file), content);
}
const jiti = createJiti(import.meta.url, { moduleCache: true, fsCache: false });
globalThis._jiti = jiti;
process.env.PRO_ROOT = pro;
process.env.AST_GREP = ast;
process.env.PI_TEST_ROOT = piRoot;
process.env.POLICY_STAGE = process.env.POLICY_EXTENSION_DIR ?? staged;
process.env.POLICY_SOURCE = here;
const suite = process.argv.includes('--integration') ? 'integration.test.ts' : 'policy.test.ts';
if (process.argv.includes('--integration')) {
  globalThis.__piTestSDK = await import(join(piRoot, 'dist/bundle/index.js'));
  globalThis.__piTestStreams = await import(join(piRoot, 'node_modules/@earendil-works/pi-ai/dist/utils/event-stream.js'));
}
await jiti.import(join(here, suite));
