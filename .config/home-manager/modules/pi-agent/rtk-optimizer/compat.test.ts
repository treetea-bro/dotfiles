import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join } from 'node:path';
const root = process.env.RTK_ROOT ?? join(homedir(), '.pi/agent/npm/node_modules/pi-rtk-optimizer');
const { createJiti } = createRequire(import.meta.url)(process.env.PI_JITI_PATH ?? 'jiti');
const jiti = createJiti(import.meta.url, { alias: { '@earendil-works/pi-coding-agent': fileURLToPath(new URL('./sdk-stub.cjs', import.meta.url)) } });
const { compactToolResult } = await jiti.import(join(root, 'src/output-compactor.ts'));
const { normalizeRtkIntegrationConfig } = await jiti.import(join(root, 'src/config-store.ts'));
const { filterMinimal } = await jiti.import(join(root, 'src/techniques/source.ts'));
let passed = 0;
function test(name: string, fn: () => void) { fn(); console.log('[PASS]', name); passed++; }
function config() { return normalizeRtkIntegrationConfig({enabled:true,mode:'rewrite',outputCompaction:{enabled:true,readCompaction:{enabled:true},sourceCodeFilteringEnabled:true,sourceCodeFiltering:'minimal',preserveExactSkillReads:true,smartTruncate:{enabled:false},truncate:{enabled:false},groupSearchOutput:false,trackSavings:false}}); }
function run(text: string, cfg = config(), input: object = {path:'/tmp/sample.ts'}, toolName = 'read') {
 const result = compactToolResult({toolName,input,content:[{type:'text',text}]}, cfg);
 return { ...result, text: result.content?.[0]?.text ?? text };
}
function anchor(i: number) { return String.fromCharCode(97+Math.floor(i/26))+String.fromCharCode(97+i%26)+'abc'; }
function pro(lines: string[]) { return lines.map((line,i) => anchor(i)+'│'+line).join('\n'); }
const source = Array.from({length:120}, (_,i) => i%3===0?'// ordinary comment '+i:i%3===1?'':'  const value'+i+' = '+i+';');
const input = pro(source);
test('independent minimal preserves every Pro code row and original indentation/anchor', () => {
 const r = run(input); assert.deepEqual(r.techniques,['source:minimal']);
 assert.equal(r.text.includes('ordinary comment'),false);
 source.forEach((line,i) => { if(line.includes('const')) assert.ok(r.text.split('\n').includes(anchor(i)+'│'+line)); });
 assert.ok(!r.text.includes('[RTK'));
 assert.equal(r.text, source.flatMap((line,i)=>line.startsWith('//')?[]:[anchor(i)+'│'+line]).join('\n'));
 const retained=r.text.split('\n').filter((line:string)=>/^[a-z]{5}│/.test(line));
 assert.ok(retained.every((line:string)=>input.split('\n').includes(line)));
});
test('independent minimal handles raw and all three legacy formats', () => {
 for (const wrap of [(s:string,i:number)=>s,(s:string,i:number)=>`${i+1}#ab:${s}`,(s:string,i:number)=>`${i+1}:ab|${s}`,(s:string,i:number)=>`${i+1}ab|${s}`]) {
  const r=run(source.map(wrap).join('\n')); assert.deepEqual(r.techniques,['source:minimal']);
  source.filter(x=>x.includes('const')).forEach(line=>assert.ok(r.text.includes(line)));
 }
});
test('exact reads: numeric offset, anchor offset, limit, short reads, read disabled', () => {
 for(const range of [{offset:1},{offset:'aaabc',limit:120},{limit:120}]) assert.equal(run(input,config(),{path:'/tmp/sample.ts',...range}).changed,false);
 assert.equal(run(pro(source.slice(0,80))).changed,false);
 const cfg=config(); cfg.outputCompaction.readCompaction.enabled=false; assert.equal(run(input,cfg).changed,false);
});
test('skill reads preserved, including npm-distributed SKILL.md', () => {
 for(const path of [join(homedir(),'.pi/agent/skills/example/a.ts'),join(homedir(),'.pi/agent/npm/node_modules/example/SKILL.md')]) assert.equal(run(input,config(),{path}).changed,false);
});
test('disabled filtering and none do not compact source', () => {
 for(const setting of ['disabled','none']) { const c=config(); if(setting==='none') c.outputCompaction.sourceCodeFiltering='none'; else c.outputCompaction.sourceCodeFilteringEnabled=false; assert.equal(run(input,c).changed,false); }
});
test('meaningful comments, docs, compiler and linter directives survive', () => {
 const comments=['// @ts-ignore','// @ts-expect-error','// eslint-disable-next-line no-alert','// SAFETY: pointer checked','// TODO: retry','/** API contract',' * not a disposable comment',' */','/*! license */','/// Rust docs','//! module docs'];
 const lines=[...comments,...source]; const out=run(pro(lines)).text;
 comments.forEach((line,i)=>assert.ok(out.split('\n').includes(anchor(i)+'│'+line)));
 assert.equal(out.includes('ordinary comment'),false);
});
test('standalone ordinary blocks removed without rebinding duplicate content anchors', () => {
 const lines=['/*','  const duplicated = 1;','*/','  const duplicated = 1;',...source];
 const r=run(pro(lines)); assert.ok(r.text.includes(anchor(3)+'│  const duplicated = 1;')); assert.ok(!r.text.includes(anchor(1)+'│'));
 const indented=['  /* ordinary block','   * remove this too','   */','// another ordinary comment','  const kept = 1;',...source];
 const filtered=run(pro(indented)).text;
 for(let i=0;i<4;i++) assert.ok(!filtered.split('\n').some(row=>row.startsWith(anchor(i)+'│')));
 assert.ok(filtered.split('\n').includes(anchor(4)+'│  const kept = 1;'));
});
test('inline block code, delimiter strings, multiline literals and unknown languages fail closed', () => {
 const cases: [string,string][]=[['const a = 1; /* note */\nconst b = 2;','typescript'],['const marker = "/*";\nconst b = 2;','typescript'],['const s = `\n// string data\n\n`;','typescript'],['s = """\n# string data\n"""','python'],['/* unterminated\ncode','typescript'],['/* outer /* nested */\ncode','rust'],['// text\nvalue','unknown']];
 for(const [text,lang] of cases) assert.equal(filterMinimal(text,lang),text);
});
test('Python directives and shebang preserved', () => {
 const text='#!/usr/bin/python\n# coding: utf-8\n# type: ignore\n# noqa\n# ordinary\nx = 1';
 const out=filterMinimal(text,'python'); assert.equal(out,text.replace('# ordinary\n',''));
});
test('userscript metadata preserved', () => {
 const text='// ==UserScript==\n// @name example\n// ==/UserScript==\n// ordinary\nconst x = 1;';
 assert.equal(filterMinimal(text,'javascript'),text.replace('// ordinary\n',''));
});
test('Pro duplicate anchors, mixed formats, unknown decorations fail closed even with truncation', () => {
 const cfg=config(); cfg.outputCompaction.smartTruncate={enabled:true,maxLines:30}; cfg.outputCompaction.truncate={enabled:true,maxChars:500};
 for(const text of [input+'\naaabc│duplicate',input.replace('ababc│','2#ab:'),'Unknown wrapper\n'+input,input.replace('ababc│','not-an-anchor│')]) assert.equal(run(text,cfg).changed,false);
});
test('Pro pagination wrapper preserved verbatim', () => {
 const suffix='[Showing lines 1-120 of 240. Use offset=epabc to continue.]';
 const r=run(input+'\n\n'+suffix); assert.ok(r.text.endsWith('\n\n'+suffix));
});
test('recompacting filtered Pro output is idempotent', () => {
 const first=run(input); assert.equal(run(first.text).changed,false);
});
test('optional smart/hard truncation never invents or cuts a Pro anchor row', () => {
 for(const kind of ['smart','hard']) { const c=config(); if(kind==='smart') c.outputCompaction.smartTruncate={enabled:true,maxLines:30}; else c.outputCompaction.truncate={enabled:true,maxChars:1000};
  const r=run(input,c); const retained=r.text.split('\n').filter((s:string)=>/^[a-z]{5}│/.test(s));
  assert.ok(retained.length>0); assert.ok(retained.every((s:string)=>input.split('\n').includes(s))); assert.ok(!r.text.includes('[RTK'));
 }
});
test('grep stays exact when grouping and truncation disabled', () => {assert.equal(run('=== sample.ts ===\n1:│ aaabc│const x=1;',config(),{},'grep').changed,false);});
test('review regressions: JSX text, prefixed raw literals, and non-LF terminators stay exact', () => {
 const fixtures: [string,string][] = [
  ['const view = <pre>\n// literal UI text\n\n\nvisible\n</pre>;', 'typescript'],
  ['let s = br#"a"\n// payload\n"b"#;', 'rust'],
  ['let s = cr#"a"\n// payload\n"b"#;', 'rust'],
  ['auto s = u8R"tag("\n// payload\n")tag";', 'cpp'],
  ...['\r','\u2028','\u2029'].map(separator => [`// ordinary${separator}const liveCode = 1;\nconst other = 2;`, 'javascript'] as [string,string]),
 ];
 for (const [text,lang] of fixtures) {
  assert.equal(filterMinimal(text,lang),text);
  const path = lang==='cpp'?'/tmp/source.cpp':lang==='rust'?'/tmp/source.rs':'/tmp/source.tsx';
  const lines=[...text.split('\n'),...source];
  for(const displayed of [lines.join('\n'),pro(lines)]) assert.equal(run(displayed,config(),{path}).changed,false);
 }
});
test('rendered Pro truncation stays within budgets without adding notices', () => {
 const lines=Array.from({length:120},(_,i)=>i%2===0?'// ordinary '+i:'const value'+i+' = '+i+';');
 const c=config(); c.outputCompaction.truncate={enabled:true,maxChars:1000};
 const hard=run(pro(lines),c); assert.ok(hard.text.length<=1000,`${hard.text.length} > 1000`);
 const smartConfig=config(); smartConfig.outputCompaction.sourceCodeFilteringEnabled=false;
 smartConfig.outputCompaction.smartTruncate={enabled:true,maxLines:20};
 const smart=run(pro(Array.from({length:120},(_,i)=>i%10===0?'export const item'+i+' = '+i+';':'const item'+i+' = '+i+';')),smartConfig);
 assert.ok(smart.text.split('\n').length<=20); assert.ok(!smart.text.includes('// ...'));
});
console.log(`${passed} compatibility tests passed.`);
