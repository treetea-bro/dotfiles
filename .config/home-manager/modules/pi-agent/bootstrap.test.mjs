import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bootstrap = fileURLToPath(new URL('./bootstrap.mjs', import.meta.url));
const verify = fileURLToPath(new URL('./extensions/comment-policy/verify-source.mjs', import.meta.url));
const apply = fileURLToPath(new URL('./rtk-optimizer/apply.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'pi-bootstrap-'));
const args = [bootstrap, root, verify, apply];
const run = (env = {}) => execFileSync(process.execPath, args, { env: { ...process.env, ...env }, encoding: 'utf8', timeout: 120000 });
const manifest = (name) => join(root, 'node_modules', name, 'package.json');

test('fresh npm root installs pinned packages and applies RTK without a Pi launch', () => {
  const output = run();
  assert.match(output, /RTK Pro compaction patch applied/);
  for (const [name, version] of [['pi-hashline-edit-pro', '7.2.1'], ['pi-rtk-optimizer', '0.9.0']]) {
    assert.equal(JSON.parse(readFileSync(manifest(name))).version, version);
    assert.equal(JSON.parse(readFileSync(join(root, 'package.json'))).dependencies[name], version);
  }
});

test('repeated activation is offline/idempotent and does not call npm', () => {
  const lock = readFileSync(join(root, 'package-lock.json'), 'utf8');
  assert.match(run({ NPM_BIN: '/nonexistent/npm' }), /already applied/);
  assert.equal(readFileSync(join(root, 'package-lock.json'), 'utf8'), lock);
});

test('unknown Pro source is rejected before any package install or overwrite', () => {
  const file = join(root, 'node_modules/pi-hashline-edit-pro/index.ts');
  const source = readFileSync(file, 'utf8');
  try {
    writeFileSync(file, source + '\nexport const unexpected = true;\n');
    const result = spawnSync(process.execPath, args, { env: { ...process.env, NPM_BIN: '/nonexistent/npm' }, encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /unsupported Pro source/i);
    assert.equal(readFileSync(file, 'utf8'), source + '\nexport const unexpected = true;\n');
  } finally { writeFileSync(file, source); }
});

test('unknown installed version is not silently replaced', () => {
  const file = manifest('pi-hashline-edit-pro');
  const source = readFileSync(file, 'utf8');
  try {
    writeFileSync(file, JSON.stringify({ ...JSON.parse(source), version: '99.0.0' }));
    const result = spawnSync(process.execPath, args, { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Refusing to replace/);
  } finally { writeFileSync(file, source); }
});

test('failed first installation fails activation instead of silently skipping patch', () => {
  const empty = mkdtempSync(join(tmpdir(), 'pi-bootstrap-failure-'));
  const result = spawnSync(process.execPath, [bootstrap, empty, verify, apply], { env: { ...process.env, NPM_BIN: '/nonexistent/npm' }, encoding: 'utf8' });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /ENOENT/);
});
