import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { mkdtempSync, cpSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import { astScanner, cleanRegions, essential, feedback } from './policy.ts';
import { verifyPro } from './verify-source.mjs';

const { diffChars } = createRequire(join(process.env.PRO_ROOT!, 'package.json'))('diff');
const scan = astScanner(process.env.AST_GREP!, process.cwd());
async function clean(after: string, before = '', file = 'test.ts') {
  const result = await cleanRegions(file, before, [{ start: 0, end: before.length, text: after }], scan, diffChars);
  assert.ok(result, 'Expected safe parse');
  return { text: result.texts[0], removed: result.removed };
}

test('new file: ordinary, TODO and unneeded doc comments removed', async () => {
  const r = await clean('// explanation\n/** docs */\nconst x = 1; // TODO: cleanup\n');
  assert.equal(r.removed, 3);
  assert.doesNotMatch(r.text, /explanation|docs|TODO/);
  assert.match(r.text, /const x = 1;/);
});
test('existing comments survive full write, new comment does not', async () => {
  const before = '// Existing\nconst x = 1;\n';
  const r = await clean('// Existing\nconst x = 2; // New\n', before);
  assert.equal(r.removed, 1);
  assert.match(r.text, /Existing/);
  assert.doesNotMatch(r.text, /New/);
});
test('unchanged file is byte-identical', async () => {
  const before = '// Existing\nconst x = 1;\n';
  assert.deepEqual(await clean(before, before), { text: before, removed: 0 });
});
test('existing comment may be intentionally deleted, never restored', async () => {
  assert.deepEqual(await clean('const x = 1;\n', '// Existing\nconst x = 1;\n'), { text: 'const x = 1;\n', removed: 0 });
});
test('duplicate new comment is not whitelisted by equal old text', async () => {
  const r = await clean('// Same\nconst a = 1;\n// Same\nconst b = 2;\n', '// Same\nconst a = 1;\nconst b = 2;\n');
  assert.equal(r.removed, 1);
  assert.ok(r.text.startsWith('// Same\nconst a = 1;\n'));
  assert.doesNotMatch(r.text.slice('// Same\nconst a = 1;\n'.length), /Same/);
  assert.equal(r.text.match(/Same/g)?.length, 1);
});
test('insert region cannot borrow a matching comment outside the range', async () => {
  const before = '// Same\nconst a = 1;\n';
  const r = await cleanRegions('test.ts', before, [{ start: before.length, end: before.length, text: '// Same\nconst b = 2;\n' }], scan, diffChars);
  assert.equal(r?.removed, 1);
});
test('compiler, tool, license and safety comments preserved', async () => {
  const after = '// @ts-expect-error\n// eslint-disable-next-line\n// prettier-ignore\n// SAFETY: checked bounds\n// SPDX-License-Identifier: MIT\n/* @vite-ignore */\nconst x = 1;\n';
  assert.deepEqual(await clean(after), { text: after, removed: 0 });
});
test('mentions and email addresses are ordinary, not tool directives', async () => {
  const r = await clean('// Ask alice@example.com\n// TODO: improve coverage\n// prettier output would look nicer\nconst x = 1;\n');
  assert.equal(r.removed, 3);
});
test('shebang and bundler directives retained', async () => {
  assert.equal(essential('#!/usr/bin/env python3', 'Python'), true);
  assert.equal(essential('/* webpackChunkName: "module" */', 'JavaScript'), true);
});
test('Python encoding/type and legacy Go build directives retained', async () => {
  const code = '# -*- coding: latin-1 -*-\n# type: ignore\nvalue = 1\n';
  assert.deepEqual(await clean(code, '', 'x.py'), { text: code, removed: 0 });
  assert.equal(essential('// +build linux', 'Go'), true);
});
test('strings, templates and regex distinguish actual comment', async () => {
  const code = 'const a = "// string"; const b = `/* raw */`; const re = /\\/\\/x/; // remove\n';
  const r = await clean(code);
  assert.equal(r.removed, 1);
  assert.match(r.text, /"\/\/ string"/);
  assert.match(r.text, /`\/\* raw \*\/`/);
  assert.match(r.text, /const re = \/\\\/\\\/x\//);
});
test('TSX text, attributes and expression comments', async () => {
  const code = 'const el = <div title="// literal">/* text */{/* delete */}<span /></div>;\n';
  const r = await clean(code, '', 'view.tsx');
  assert.equal(r.removed, 1);
  assert.match(r.text, /\/\* text \*\//);
  assert.match(r.text, /title="\/\/ literal"/);
});
test('Python raw and triple strings are not comments', async () => {
  const code = 'a = r"# raw"\nb = """# triple\n// literal"""\n# remove\n';
  const r = await clean(code, '', 'test.py');
  assert.equal(r.removed, 1);
  assert.match(r.text, /# raw/);
  assert.match(r.text, /# triple/);
});
test('Rust raw strings and nested comments', async () => {
  const code = 'fn main() { let s = r###"// raw /* keep */"###; /* outer /* inner */ end */ }\n';
  const r = await clean(code, '', 'test.rs');
  assert.equal(r.removed, 1);
  assert.match(r.text, /\/\/ raw \/\* keep \*\//);
});
test('Rust docs are compiler attributes and conservatively retained', async () => {
  const code = '/// API doc\nfn main() {}\n';
  assert.deepEqual(await clean(code, '', 'test.rs'), { text: code, removed: 0 });
});
test('Unicode byte ranges preserve adjacent code', async () => {
  const r = await clean('const emoji = "😺"; /* 설명 */ const 한글 = 2;\n');
  assert.equal(r.removed, 1);
  assert.match(r.text, /😺/);
  assert.match(r.text, /const 한글 = 2;/);
});
test('inline comments separate tokens; all line endings retained', async () => {
  const r = await clean('const/* explain */x = 1;\r\n// hi\r\n');
  assert.equal(r.removed, 2);
  assert.equal(r.text.match(/\r\n/g)?.length, 2);
  assert.equal(vm.runInNewContext(r.text + 'x'), 1);
});
test('ASI and JavaScript runtime semantics unchanged', async () => {
  const code = 'function f() { return /* explain\n*/ 12; }\nf();';
  const r = await clean(code, '', 'test.js');
  assert.equal(vm.runInNewContext(code), vm.runInNewContext(r.text));
  assert.equal(r.removed, 1);
});
test('invalid syntax and unsupported language are left untouched', async () => {
  assert.equal(await cleanRegions('bad.ts', '', [{ start: 0, end: 0, text: '// hi\nconst x = ;' }], scan, diffChars), undefined);
  assert.equal(await cleanRegions('test.nix', '', [{ start: 0, end: 0, text: '# hi\n{}' }], scan, diffChars), undefined);
});
test('missing parser and diff budget exhaustion leave input untouched', async () => {
  assert.equal(await cleanRegions('x.ts', '', [{ start: 0, end: 0, text: '// hi\n' }], astScanner('/missing/ast-grep', '/'), diffChars), undefined);
  assert.equal(await cleanRegions('x.ts', '', [{ start: 0, end: 0, text: '// hi\n' }], scan, () => undefined), undefined);
});
test('no-comment edit has no feedback count; feedback string exact', async () => {
  assert.equal((await clean('const x = 1;')).removed, 0);
  assert.equal(feedback(2), '[Clean Comments] Removed 2 new comments. Only essential comments are allowed.');
});
test('Go cgo is skipped conservatively', async () => {
  assert.equal(await cleanRegions('x.go', '', [{ start: 0, end: 0, text: 'package main\n/* #include <stdio.h> */\nimport "C"\n' }], scan, diffChars), undefined);
});
test('Pro checksum validation rejects modified and future sources', () => {
  assert.equal(verifyPro(process.env.PRO_ROOT), true);
  const target = mkdtempSync(join(tmpdir(), 'pro-verification-'));
  cpSync(process.env.PRO_ROOT!, target, { recursive: true });
  writeFileSync(join(target, 'src/insert.ts'), 'unsupported');
  assert.throws(() => verifyPro(target), /unsupported Pro source/);
  writeFileSync(join(target, 'package.json'), '{"name":"pi-hashline-edit-pro","version":"8.0.0"}');
  assert.throws(() => verifyPro(target), /requires/);
});
