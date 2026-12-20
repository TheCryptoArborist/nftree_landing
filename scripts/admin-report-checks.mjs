import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {handleReport} from '../marketplace/admin-reports.mjs';
import {adminOrigin,reportMessage} from '../public/marketplace/admin-report.js';
import {projectAdmin,destinations} from '../public/marketplace/payout-proof.js';
import {summarize} from '../public/marketplace/settlements/distributions.js';

for(const path of ['payouts/payouts','settlements/ledger','admin-report','settlements/distributions','settlements/manual-review'])
 execFileSync(process.execPath,['--check','public/marketplace/isolated/marketplace/'+path+'.js']);
const seen=new Set(),queries=[];
const db={query:async sql=>{
 queries.push(sql);
 return {rows:sql.includes('to_regclass')?[{receipts:null,reviews:null}]:[]};
},release:()=>queries.push('release')};
const deps={
 getDatabase:()=>({pool:{connect:async()=>db}}),
 getStore:()=>({set:async(key,value,options)=>{
  assert.deepEqual(options,{onlyIfNew:true});
  assert.match(key,/^[a-f0-9]{64}$/);
  assert.equal(value,'1');
  const modified=!seen.has(key);
  seen.add(key);
  return {modified};
 }}),
 verify:async(bytes,signature,{address})=>signature==='fixture'&&new TextDecoder().decode(bytes).includes(address)
};
const payload={wallet:projectAdmin,purpose:'poolLedger',nonce:'a'.repeat(64),time:Date.now(),signature:'fixture'};
const request=(changes={},origin=adminOrigin)=>handleReport(new Request(adminOrigin+'/reports',{
 method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({...payload,...changes})
}),deps);
assert.ok(reportMessage(payload).startsWith(adminOrigin));
assert.equal((await request({},'https://nftree.net')).status,403);
for(const change of [{signature:'bad'},{time:0},{time:Date.now()+300000},{wallet:destinations[0]},
 {purpose:'payoutProof'},{purpose:'payment'},{nonce:'a'}])assert.equal((await request(change)).status,403);
assert.equal(seen.size,0);
assert.equal(queries.length,0);
const proof=await request({purpose:'payoutProof',wallet:destinations[0]});
assert.equal(proof.status,200);
assert.equal((await proof.json()).payments,false);
assert.equal(queries.length,0);
const ledger=await request();
assert.equal(ledger.status,200);
assert.equal((await ledger.json()).available,false);
assert.equal((await request()).status,409);
assert.equal((await request({purpose:'payoutStatus'})).status,200);
assert.equal(queries.length,10);
for(const i of [0,5]){
 assert.equal(queries[i],'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 assert.match(queries[i+1],/^SET LOCAL statement_timeout/);
 assert.match(queries[i+2],/^SELECT /);
 assert.deepEqual(queries.slice(i+3,i+5),['ROLLBACK','release']);
}
const totals=summarize([{status:'pending',recipient:destinations[2]},
 {status:'paid',recipient:null},{status:'hold',recipient:destinations[3]}]);
assert.deepEqual(totals.map(t=>[t.pending,t.paid]),[
 [20000000000n,20000000000n],[1250000000n,1250000000n],[2750000000n,3750000000n],[1000000000n,0n]]);
console.log('Admin report checks passed with isolated fixtures');
