#!/usr/bin/env node
// Version- and content-gated local patch. Never patch an unknown upstream tree.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, renameSync, statSync, existsSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = process.env.RTK_ROOT ?? join(homedir(), '.pi/agent/npm/node_modules/pi-rtk-optimizer');
const patchFile = fileURLToPath(new URL('./pro-compaction.patch', import.meta.url));
const patchBin = process.env.RTK_PATCH_BIN ?? 'patch';
const args = new Set(process.argv.slice(2));
if ([...args].some(x => !['--check','--rollback','--if-installed'].includes(x))) throw new Error('Usage: apply.mjs [--check | --rollback] [--if-installed]');
if (args.has('--if-installed') && !existsSync(join(root,'package.json'))) { console.log('RTK is not installed yet; rerun Home Manager activation after installing it.'); process.exit(0); }
const version = JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version;
if (version !== '0.9.0') throw new Error(`Refusing to patch RTK ${version}; this patch targets 0.9.0 only.`);
const manifest = {
 'src/output-compactor.ts': ['ea6d5a7793e36f0e6a861baccb2c33647631cfbb5d323d9b5f874c7203e37efb','160342ff3bc018838decce83d8c47b31fa075786c117bd57497f6c99e4bce8cf'],
 'src/techniques/source.ts': ['a06a884bebccfca099b5d208bdee9af7c4298b2cadf8ab79ea6f09f760e9d9ad','7f59755320feba76e3fa06660fc13323518e9dd5eb1fcf65f550940ab21ccd10'],
 'src/index.ts': ['07e3c79cc487ad8a15528058695836d61fc94483f09967209415af66efca5f01','73eda359bb3bd752bb272b7dc8964e075f44980aa0c474b45005b1e9b5a01dd5'],
};
const normalize = text => text.replace(/\r\n/g,'\n');
const hash = text => createHash('sha256').update(normalize(text)).digest('hex');
const snapshots = Object.fromEntries(Object.keys(manifest).map(path => [path,readFileSync(join(root,path),'utf8')]));
const states = Object.entries(manifest).map(([path, hashes]) => {
 const state = hashes.indexOf(hash(snapshots[path]));
 if(state < 0) throw new Error(`Refusing to overwrite locally modified or unknown file: ${path}`);
 return state;
});
if (!states.every(state => state === states[0])) throw new Error('Mixed patched/unpatched files; refusing partial tree. Restore the package before retrying.');
const alreadyPatched = states[0] === 1;
const stage = mkdtempSync(join(tmpdir(),'rtk-pro-patch-'));
function patch(reverse = false) {
 execFileSync(patchBin,['-p1','--batch','--fuzz=0',...(reverse?['-R']:[]),'-i',patchFile],{cwd:stage,stdio:'pipe'});
}
function validate(state) {
 for(const [path,hashes] of Object.entries(manifest)) if(hash(readFileSync(join(stage,path),'utf8')) !== hashes[state]) throw new Error(`Patch result checksum mismatch: ${path}`);
}
function atomicWrite(path,text) {
 const tmp = path + '.rtk-pro-tmp';
 if (existsSync(tmp)) throw new Error(`Temporary file already exists: ${tmp}`);
 try { writeFileSync(tmp,text,{flag:'wx',mode:statSync(path).mode}); renameSync(tmp,path); }
 finally { if(existsSync(tmp)) rmSync(tmp); }
}
try {
 for(const [path,text] of Object.entries(snapshots)) { mkdirSync(dirname(join(stage,path)),{recursive:true}); writeFileSync(join(stage,path),normalize(text)); }
 if(alreadyPatched) patch(true);
 validate(0);
 if(!args.has('--rollback')) { patch(); validate(1); }
 if(args.has('--check')) console.log('RTK patch validated: exact checksums and zero-fuzz application; installed files unchanged.');
 else if(alreadyPatched === !args.has('--rollback')) console.log(alreadyPatched?'RTK Pro compaction patch already applied.':'RTK package already unpatched.');
 else {
  for(const [path,text] of Object.entries(snapshots)) if(readFileSync(join(root,path),'utf8')!==text) throw new Error(`Concurrent package change: ${path}`);
  const written=[];
  try {
   for(const path of Object.keys(manifest)) { atomicWrite(join(root,path),readFileSync(join(stage,path),'utf8')); written.push(path); }
  } catch(error) { for(const path of written) atomicWrite(join(root,path),snapshots[path]); throw error; }
  console.log(args.has('--rollback')?'RTK patch rolled back. Reload Pi.':'RTK Pro compaction patch applied. Reload Pi.');
 }
} finally { rmSync(stage,{recursive:true,force:true}); }
