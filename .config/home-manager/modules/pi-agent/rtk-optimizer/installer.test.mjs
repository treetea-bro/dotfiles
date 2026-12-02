import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const actual = process.env.RTK_ROOT ?? join(homedir(), '.pi/agent/npm/node_modules/pi-rtk-optimizer');
const stage = mkdtempSync(join(tmpdir(),'rtk-installer-test-'));
const script = fileURLToPath(new URL('./apply.mjs',import.meta.url));
const files=['src/output-compactor.ts','src/techniques/source.ts','src/index.ts'];
const env={...process.env,RTK_ROOT:stage};
const snapshot=()=>files.map(path=>readFileSync(join(stage,path),'utf8'));
const run=(...args)=>execFileSync(process.execPath,[script,...args],{env,encoding:'utf8'});
try {
 writeFileSync(join(stage,'package.json'),JSON.stringify({version:'0.9.0'}));
 for(const path of files) {mkdirSync(dirname(join(stage,path)),{recursive:true});writeFileSync(join(stage,path),readFileSync(join(actual,path)));}
 const patched=snapshot();
 run('--check');assert.deepEqual(snapshot(),patched);
 run();assert.deepEqual(snapshot(),patched);
 console.log('[PASS] check and repeated apply do not alter patched files');
 run('--rollback');const original=snapshot();assert.notDeepEqual(original,patched);
 run('--check');assert.deepEqual(snapshot(),original);
 run();assert.deepEqual(snapshot().map(x=>x.replace(/\r\n/g,'\n')),patched.map(x=>x.replace(/\r\n/g,'\n')));
 console.log('[PASS] rollback, fresh validation, and reapply reproduce exact patched source');
 writeFileSync(join(stage,'package.json'),JSON.stringify({version:'0.9.1'}));
 assert.notEqual(spawnSync(process.execPath,[script],{env}).status,0);assert.deepEqual(snapshot().map(x=>x.replace(/\r\n/g,'\n')),patched.map(x=>x.replace(/\r\n/g,'\n')));
 console.log('[PASS] unknown version rejected without writes');
 writeFileSync(join(stage,'package.json'),JSON.stringify({version:'0.9.0'}));
 writeFileSync(join(stage,files[0]),readFileSync(join(stage,files[0]),'utf8')+'\n// local modification\n');
 const modified=snapshot(); assert.notEqual(spawnSync(process.execPath,[script],{env}).status,0);assert.deepEqual(snapshot(),modified);
 console.log('[PASS] unknown local modifications rejected without writes');
} finally {rmSync(stage,{recursive:true,force:true});}
