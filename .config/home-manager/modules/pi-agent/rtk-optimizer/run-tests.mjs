import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require=createRequire(import.meta.url);
let jiti=process.env.PI_JITI_PATH;
if(!jiti) {
 const candidates=['jiti'];
 try {
  const pi=realpathSync(execFileSync('which',['pi'],{encoding:'utf8'}).trim());
  try {candidates.push(createRequire(pi).resolve('jiti'));} catch {}
  candidates.push(join(dirname(pi),'../lib/node_modules/pi-monorepo/node_modules/jiti'));
 } catch {}
 for(const candidate of candidates) {try {jiti=require.resolve(candidate);break;} catch {}}
}
if(!jiti) throw new Error('Cannot locate Pi\'s jiti. Set PI_JITI_PATH to its installed jiti module path.');
const env={...process.env,PI_JITI_PATH:jiti};
const files=process.argv.includes('--demo') ? ['demo.ts'] : ['compat.test.ts','installer.test.mjs'];
for(const file of files) execFileSync(process.execPath,[fileURLToPath(new URL(file,import.meta.url))],{env,stdio:'inherit'});
