import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join } from 'node:path';
const { createJiti } = createRequire(import.meta.url)(process.env.PI_JITI_PATH ?? 'jiti');
const jiti = createJiti(import.meta.url, { alias: { '@earendil-works/pi-coding-agent': fileURLToPath(new URL('./sdk-stub.cjs', import.meta.url)) } });
const root = process.env.RTK_ROOT ?? join(homedir(), '.pi/agent/npm/node_modules/pi-rtk-optimizer');
const { compactToolResult } = await jiti.import(join(root, 'src/output-compactor.ts'));
const { normalizeRtkIntegrationConfig } = await jiti.import(join(root, 'src/config-store.ts'));
const config = normalizeRtkIntegrationConfig({enabled:true,mode:'rewrite',outputCompaction:{enabled:true,readCompaction:{enabled:true},sourceCodeFilteringEnabled:true,sourceCodeFiltering:'minimal',preserveExactSkillReads:true,smartTruncate:{enabled:false},truncate:{enabled:false},groupSearchOutput:false,trackSavings:false}});
function anchor(i: number) { return String.fromCharCode(97+Math.floor(i/26))+String.fromCharCode(97+i%26)+'abc'; }
function pro(lines: string[]) { return lines.map((s,i)=>anchor(i)+'│'+s).join('\n'); }
function run(text: string, input: object = {path:'/tmp/demo.ts'}) {
 const result=compactToolResult({toolName:'read',input,content:[{type:'text',text}]},config);
 return {...result,text:result.content?.[0]?.text ?? text};
}
const head=[
 '// ordinary comment: remove me',
 '',
 '/** API contract: keep me */',
 '// @ts-expect-error intentional test',
 'export function getUser(id: number) {',
 '  // ordinary implementation comment',
 '  return db.find(id);',
 '}',
 '// SAFETY: caller validates the id',
];
// 81 rows are necessary: RTK intentionally bypasses read compaction at <=80.
const lines=[...head,...Array.from({length:72},(_,i)=>'// ordinary padding '+(i+1))];
const input=pro(lines);
console.log('CONFIG: minimal ON; smartTruncate OFF; truncate OFF');
console.log('\n=== A: 81-row Pro read without offset/limit ===');
console.log('INPUT (first 9 rows; remaining 72 rows are ordinary padding comments):\n'+input.split('\n').slice(0,9).join('\n'));
const output=run(input);
assert.equal(output.changed,true);
assert.deepEqual(output.techniques,['source:minimal']);
assert.ok(!output.text.includes('[RTK'));
for(const i of [2,3,4,6,7,8]) assert.ok(output.text.split('\n').includes(input.split('\n')[i]));
console.log('OUTPUT (complete):\n'+output.text);
console.log('changed='+output.changed+'; techniques='+JSON.stringify(output.techniques));
console.log('\n=== B: same 81 rows with offset=aaabc, limit=81 ===');
const exact=run(input,{path:'/tmp/demo.ts',offset:'aaabc',limit:81});
assert.equal(exact.text,input);
console.log('changed='+exact.changed+'; output === input: '+(exact.text===input));
console.log('OUTPUT (first 2 rows; all 81 retained):\n'+exact.text.split('\n').slice(0,2).join('\n'));
console.log('\n=== C: raw-string payload is not a comment ===');
const raw=pro(['let s = cr#"a"','// payload: this is string data','"b"#;',...Array.from({length:78},()=> '// ordinary padding')]);
const safe=run(raw,{path:'/tmp/demo.rs'});
assert.equal(safe.text,raw);
console.log('INPUT (first 3 of 81 rows):\n'+raw.split('\n').slice(0,3).join('\n'));
console.log('OUTPUT (first 3 of 81 rows):\n'+safe.text.split('\n').slice(0,3).join('\n'));
console.log('changed='+safe.changed+'; output === input: '+(safe.text===raw));
console.log('\n=== D: short read (9 rows) ===');
const short=pro(head), shortOutput=run(short);
assert.equal(shortOutput.text,short);
console.log('changed='+shortOutput.changed+'; output === input: '+(shortOutput.text===short));
console.log('\nAll demo assertions passed. Anchors are synthetic fixtures, not served file-edit anchors.');
