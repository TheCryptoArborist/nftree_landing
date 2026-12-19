import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {deserialize} from '@mysten/move-bytecode-template';
import {layout,check} from './layout.mjs';
const json=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8'));
const published=json('v16.json').package.modules.nodes;
const before=layout(published.map(n=>deserialize(Buffer.from(n.bytes,'base64'))));
const dir=process.argv[2],release=[],sizes={};
for(const file of readdirSync(dir).filter(n=>n.endsWith('.mv')).sort()){
 const bytes=readFileSync(join(dir,file));
 const m=deserialize(bytes);
 assert.equal(file,m.identifiers[m.module_handles[m.self_module_handle_idx].name]+'.mv');
 release.push(m);
 sizes[file]=bytes.length;
 console.log('Garden release',file,bytes.length,createHash('sha256').update(bytes).digest('hex'));
}
const after=layout(release);
console.log('Compared against V16',check(before,after));
const routes=Object.entries(json('routes.json'));
assert.equal(routes.length,23);
for(const [name,mod] of routes){
 const key=Object.keys(before).find(k=>k.endsWith('::'+mod));
 const old=before[key].calls[name], next=after[key].calls['safe_'+name];
 assert.deepEqual(next,['Private',true,...old.slice(2)],'Incorrect private entry '+name);
}
for(const [mod,abi] of Object.entries(after)){
 const added=Object.keys(abi.calls).filter(n=>!Object.hasOwn(before[mod].calls,n));
 const expected=routes.filter(([,owner])=>mod.endsWith('::'+owner)).map(([n])=>'safe_'+n);
 assert.deepEqual(added.sort(),expected.sort(),'Unexpected callable surface '+mod);
}
let closed=0;
for(const m of release){
 for(const f of m.function_defs){
  const name=m.identifiers[m.function_handles[f.function].name];
  assert(!name.includes('for_testing')&&!name.endsWith('_tests'),'Test code in release');
  if(name.startsWith('internal_')||['restore_pending','at_entry'].includes(name)){
   assert(!f.is_entry&&f.visibility!=='Public','Unprotected game function '+name);
  }
  if(routes.some(([n])=>name===n)||['create_battle','create_pvp_battle_v2','create_pvp_battle_v3',
   'create_ranked_bot_battle_v2','create_ranked_bot_battle_v2_from_kiosk','miss','rand_inclusive'].includes(name)){
   const code=f.code.code;
   assert(code.at(-1)==='Abort'&&!code.includes('Ret')&&
    !code.some(op=>typeof op==='object'&&('Call' in op||'CallGeneric' in op)), 'Legacy call still active '+name);
   closed++;
  }
 }
}
assert.equal(closed,30);
const total=Object.values(sizes).reduce((a,b)=>a+b,0);
assert(total<102400,'Review the full package size');
console.log('Garden bytecode screen passed. 23 guarded entries, 30 retired paths. Module bytes',total);
