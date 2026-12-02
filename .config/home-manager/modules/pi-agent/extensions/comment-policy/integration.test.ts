import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';

const sdk = (globalThis as any).__piTestSDK;
const { AssistantMessageEventStream } = (globalThis as any).__piTestStreams;
const root = mkdtempSync(join(tmpdir(), 'comment-policy-session-'));
const agentDir = join(root, 'agent');
const cwd = join(root, 'workspace');
mkdirSync(agentDir); mkdirSync(cwd);
const modules = join(homedir(), '.pi/agent/npm/node_modules');
const settingsManager = sdk.SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } });
const loader = new sdk.DefaultResourceLoader({
  cwd, agentDir, settingsManager, noSkills: true, noPromptTemplates: true, noThemes: true,
  additionalExtensionPaths: [join(modules, 'billion-context-pi'), join(process.env.POLICY_STAGE!, 'index.ts')],
});
await loader.reload();
const extensionErrors = loader.getExtensions().errors;
assert.deepEqual(extensionErrors, [], JSON.stringify(extensionErrors));
const runtime = await sdk.ModelRuntime.create({ authPath: join(agentDir, 'auth.json'), modelsPath: join(agentDir, 'models.json') });
await runtime.setRuntimeApiKey('openai', 'deterministic-test-not-a-real-key');
const model = runtime.getModel('openai', 'gpt-4o-mini');
assert.ok(model);
const { session } = await sdk.createAgentSession({ cwd, agentDir, resourceLoader: loader, modelRuntime: runtime, model,
  thinkingLevel: 'off', settingsManager, sessionManager: sdk.SessionManager.inMemory(cwd) });
const errors: unknown[] = [];
const notifications: string[] = [];
const uiContext = new Proxy({ notify: (message: string) => { notifications.push(message); } }, { get: (target, key) => (target as any)[key] ?? (() => undefined) });
await session.bindExtensions({ uiContext, onError: (e: unknown) => { errors.push(e); console.error('EXTENSION ERROR', e); } });
let current: Array<{ name: string; arguments: object }> = [];
let turn = 0;
let serial = 0;
const evidence: any[] = [];
let visible: any[] = [];
session.agent.streamFunction = (_model: unknown, context: any) => {
  const output = new AssistantMessageEventStream();
  const content = turn++ === 0 ? current.map((call) => ({ type: 'toolCall', id: `call-${++serial}`, name: call.name, arguments: structuredClone(call.arguments) })) : [{ type: 'text', text: 'Done.' }];
  if (content[0]?.type === 'text') visible = context.messages.filter((m: any) => m.role === 'toolResult').map((m: any) => structuredClone(m));
  const message = { role: 'assistant', content, api: model.api, provider: model.provider, model: model.id,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: content[0]?.type === 'toolCall' ? 'toolUse' : 'stop', timestamp: Date.now() };
  output.push({ type: 'start', partial: message });
  output.push({ type: 'done', reason: message.stopReason, message });
  output.end(message);
  return output;
};
async function run(label: string, calls: typeof current, file?: string) {
  current = calls; turn = 0;
  const start = visible.length;
  await session.prompt(label);
  const results = visible.slice(start);
  assert.equal(results.length, calls.length, `tool results missing: ${label}: ${JSON.stringify(session.messages)}`);
  const item = { label, input: structuredClone(calls), toolResults: results, ...(file ? { stored: readFileSync(join(cwd, file), 'utf8') } : {}) };
  evidence.push(item);
  return item;
}
function text(result: any) { return result.content.filter((c: any) => c.type === 'text').map((c: any) => c.text).join('\n'); }
async function anchors(file: string) {
  const result = await run(`Read ${file}`, [{ name: 'read', arguments: { path: file } }]);
  assert.ok(!result.toolResults[0].isError, text(result.toolResults[0]));
  return [...text(result.toolResults[0]).matchAll(/^([a-z]{5})│(.*)$/gm)].map((m) => ({ anchor: m[1], text: m[2] }));
}
const notice = '[Clean Comments] Removed 1 new comments. Only essential comments are allowed.';
try {
  const longSource = '// Ordinary existing comment hidden by RTK\n// SAFETY: essential read comment\n' + Array.from({ length: 90 }, (_, i) => `export const value${i} = ${i};`).join('\n') + '\n';
  writeFileSync(join(cwd, 'long.ts'), longSource);
  const longRead = await run('RTK minimal actively compacts long anchored read', [{ name: 'read', arguments: { path: 'long.ts' } }], 'long.ts');
  assert.doesNotMatch(text(longRead.toolResults[0]), /Ordinary existing comment/);
  assert.match(text(longRead.toolResults[0]), /SAFETY: essential/);
  assert.equal(text(longRead.toolResults[0]).split('\n').filter((line) => /^[a-z]{5}│export const value\d+ = \d+;$/.test(line)).length, 90);
  assert.match(longRead.stored!, /Ordinary existing comment/);
  assert.ok((longRead.toolResults[0].details?.metadata?.rtkCompaction?.techniques ?? longRead.toolResults[0].details?.rtkCompaction?.techniques ?? []).includes('source:minimal'), JSON.stringify(longRead.toolResults[0].details));
  const write = await run('New write', [{ name: 'write', arguments: { path: 'new.ts', content: '// New\nexport const x = 1;\n' } }], 'new.ts');
  assert.doesNotMatch(write.stored!, /\/\/ New/);
  assert.match(text(write.toolResults[0]), /\[Clean Comments\] Removed 1 new comments\./);

  writeFileSync(join(cwd, 'existing.ts'), '// Existing\nexport const x = 1;\n');
  const rewrite = await run('Existing full write', [{ name: 'write', arguments: { path: 'existing.ts', content: '// Existing\nexport const x = 2; // New\n' } }], 'existing.ts');
  assert.match(rewrite.stored!, /Existing/); assert.doesNotMatch(rewrite.stored!, /New/);
  assert.ok(text(rewrite.toolResults[0]).includes(notice));

  let rows = await anchors('existing.ts');
  const insert = await run('Path-free insert', [{ name: 'insert', arguments: { anchor: rows.find((r) => r.text.includes('export const'))!.anchor, direction: 'after', text: '// Inserted\nexport const y = 3;' } }], 'existing.ts');
  assert.ok(!insert.toolResults[0].isError, text(insert.toolResults[0]));
  assert.doesNotMatch(insert.stored!, /Inserted/); assert.match(insert.stored!, /export const y = 3/);
  assert.ok(text(insert.toolResults[0]).includes(notice));

  rows = await anchors('existing.ts');
  const x = rows.find((r) => r.text.includes('export const x'))!.anchor;
  const replace = await run('Path-free replace', [{ name: 'replace', arguments: { remove_from: x, remove_to: x, text: 'export const x = 4; // Replaced' } }], 'existing.ts');
  assert.ok(!replace.toolResults[0].isError, text(replace.toolResults[0]));
  assert.doesNotMatch(replace.stored!, /Replaced/); assert.ok(text(replace.toolResults[0]).includes(notice));

  rows = await anchors('existing.ts');
  const y = rows.find((r) => r.text.includes('export const y'))!.anchor;
  const match = await run('Path-free replace_match', [{ name: 'replace_match', arguments: { replace_from: y, replace_to: y, match: '3', replacement: '5 /* detail */' } }], 'existing.ts');
  assert.ok(!match.toolResults[0].isError, text(match.toolResults[0]));
  assert.doesNotMatch(match.stored!, /detail/); assert.ok(text(match.toolResults[0]).includes(notice));

  rows = await anchors('existing.ts');
  const code = rows.filter((r) => r.text.startsWith('export const'));
  const batch = await run('Two-member Pro batch', code.map((r, i) => ({ name: 'replace', arguments: { remove_from: r.anchor, remove_to: r.anchor, text: `export const ${i ? 'y' : 'x'} = ${i + 10}; // Batch ${i}` } })), 'existing.ts');
  assert.equal(batch.toolResults.length, 2);
  assert.ok(batch.toolResults.every((r) => !r.isError), batch.toolResults.map(text).join('\n'));
  assert.doesNotMatch(batch.stored!, /Batch/);
  assert.doesNotMatch(text(batch.toolResults[0]), /\[Clean Comments\]/);
  assert.match(text(batch.toolResults[1]), /\[Clean Comments\] Removed 2 new comments\./);

  const rangeSource = '// Existing range comment\nexport const n = 1;\n';
  writeFileSync(join(cwd, 'range.ts'), rangeSource);
  const servedRange = await run('Serve existing range via unchanged write', [{ name: 'write', arguments: { path: 'range.ts', content: rangeSource } }], 'range.ts');
  const rangeRows = [...text(servedRange.toolResults[0]).matchAll(/^([a-z]{5})│/gm)].map((m) => m[1]);
  const range = await run('Range replace keeps existing comment', [{ name: 'replace', arguments: { remove_from: rangeRows[0], remove_to: rangeRows[1], text: '// Existing range comment\nexport const n = 2; // Added range comment' } }], 'range.ts');
  assert.ok(!range.toolResults[0].isError, text(range.toolResults[0]));
  assert.match(range.stored!, /Existing range comment/);
  assert.doesNotMatch(range.stored!, /Added range comment/);
  assert.ok(text(range.toolResults[0]).includes(notice));

  writeFileSync(join(cwd, 'many.ts'), 'export const a = (1); export const b = (1);\n');
  const manyRows = await anchors('many.ts');
  const many = await run('replace_match removes each occurrence comment', [{ name: 'replace_match', arguments: { replace_from: manyRows[0].anchor, replace_to: manyRows[0].anchor, match: '1', replacement: '2 /* New at each match */' } }], 'many.ts');
  assert.ok(!many.toolResults[0].isError, text(many.toolResults[0]));
  assert.doesNotMatch(many.stored!, /New at each match/);
  assert.match(text(many.toolResults[0]), /\[Clean Comments\] Removed 2 new comments\./);

  rows = await anchors('existing.ts');
  const badAnchor = rows.find((r) => r.text.startsWith('export const'))!.anchor;
  const saved = readFileSync(join(cwd, 'existing.ts'), 'utf8');
  const aborted = await run('Overlapping batch abort has no removal notice', [
    { name: 'replace', arguments: { remove_from: badAnchor, remove_to: badAnchor, text: 'export const x = 20; // first' } },
    { name: 'replace', arguments: { remove_from: badAnchor, remove_to: badAnchor, text: 'export const x = 21; // second' } },
  ], 'existing.ts');
  assert.equal(aborted.stored, saved);
  assert.ok(aborted.toolResults.some((r) => r.isError));
  assert.ok(aborted.toolResults.every((r) => !text(r).includes('[Clean Comments]')));

  const essentialWrite = await run('Essential new comments kept without notice', [{ name: 'write', arguments: { path: 'essential.ts', content: '// @ts-expect-error\n// SAFETY: required invariant\nexport const safe = unknownValue;\n' } }], 'essential.ts');
  assert.match(essentialWrite.stored!, /@ts-expect-error/);
  assert.match(essentialWrite.stored!, /SAFETY/);
  assert.doesNotMatch(text(essentialWrite.toolResults[0]), /\[Clean Comments\]/);

  rows = await anchors('existing.ts');
  const commentOnly = await run('Comment-only insert completes without retry', [{ name: 'insert', arguments: { anchor: rows.find((r) => r.text.startsWith('export const'))!.anchor, direction: 'before', text: '// Comment only' } }], 'existing.ts');
  assert.ok(!commentOnly.toolResults[0].isError, text(commentOnly.toolResults[0]));
  assert.doesNotMatch(commentOnly.stored!, /Comment only/);
  assert.ok(text(commentOnly.toolResults[0]).includes(notice));
  writeFileSync(join(cwd, 'cross.ts'), 'export const a = 1;\nexport const b = 2;\n');
  const crossRows = await anchors('cross.ts');
  const cross = await run('Cross-call block comment is conservatively left alone', [
    { name: 'replace', arguments: { remove_from: crossRows[0].anchor, remove_to: crossRows[0].anchor, text: 'export const a = 1; /* cross-call explanation' } },
    { name: 'replace', arguments: { remove_from: crossRows[1].anchor, remove_to: crossRows[1].anchor, text: 'ends here */ export const b = 2;' } },
  ], 'cross.ts');
  assert.ok(cross.toolResults.every((r) => !r.isError));
  assert.match(cross.stored!, /cross-call explanation/);
  assert.ok(cross.toolResults.every((r) => !text(r).includes('[Clean Comments]')));

  const quiet = await run('Comment-free write is silent', [{ name: 'write', arguments: { path: 'quiet.ts', content: 'export const value = 1;\n' } }], 'quiet.ts');
  assert.doesNotMatch(text(quiet.toolResults[0]), /\[Clean Comments\]/);

  const stale = await run('Stale anchor remains rejected', [{ name: 'replace', arguments: { remove_from: 'zzzzz', remove_to: 'zzzzz', text: 'export const bad = 1; // new' } }], 'existing.ts');
  assert.ok(stale.toolResults[0].isError);
  assert.match(text(stale.toolResults[0]), /E_STALE_ANCHOR/);
  assert.doesNotMatch(text(stale.toolResults[0]), /\[Clean Comments\]/);

  writeFileSync(join(cwd, 'copy.ts'), '// Existing copied\nexport const a = 1;\nexport const b = 2;\n');
  rows = await anchors('copy.ts');
  const copy = await run('Copy keeps old comments', [{ name: 'copy', arguments: { source_from: rows[0].anchor, source_to: rows[0].anchor, anchor: rows[2].anchor, direction: 'after' } }], 'copy.ts');
  assert.ok(!copy.toolResults[0].isError, text(copy.toolResults[0]));
  assert.equal(copy.stored!.match(/Existing copied/g)?.length, 2);
  assert.doesNotMatch(text(copy.toolResults[0]), /\[Clean Comments\]/);
  rows = await anchors('copy.ts');
  const move = await run('Move keeps old comments', [{ name: 'move', arguments: { source_from: rows[0].anchor, source_to: rows[0].anchor, anchor: rows[2].anchor, direction: 'after' } }], 'copy.ts');
  assert.ok(!move.toolResults[0].isError, text(move.toolResults[0]));
  assert.equal(move.stored!.match(/Existing copied/g)?.length, 2);
  assert.doesNotMatch(text(move.toolResults[0]), /\[Clean Comments\]/);

  assert.doesNotMatch(session.systemPrompt, /Only essential comments are allowed/);
  assert.deepEqual(errors, []);
  const output = join(process.env.POLICY_SOURCE!, 'integration-evidence.json');
  writeFileSync(output, JSON.stringify({ runtime: sdk.VERSION, mode: 'Real SDK AgentSession, deterministic model transport (no external LLM)', extensions: loader.getExtensions().extensions.map((e: any) => e.path), workspace: cwd, notifications, scenarios: evidence }, null, 2) + '\n');
  console.log(`PASS: ${evidence.length} real Pi session tool-call scenarios. Evidence: ${output}`);
  console.log(JSON.stringify(evidence.filter((e) => !e.label.startsWith('Read ')), null, 2));
} finally {
  session.dispose();
}
