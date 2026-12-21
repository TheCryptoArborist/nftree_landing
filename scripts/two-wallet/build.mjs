import {build} from 'vite';
import {mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const outDir=await mkdtemp(join(tmpdir(),'dual-'));
await build({configFile:false,publicDir:false,logLevel:'error',build:{outDir,emptyOutDir:false,
 lib:{entry:process.argv.includes('--permanent')?'scripts/permanent-pilot/run.mjs':'scripts/two-wallet/run.mjs',formats:['iife'],name:'Dual',fileName:()=> 'fixture.js'}}});
console.log(outDir);
