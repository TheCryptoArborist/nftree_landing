import {validatorReader,readMainnet} from '../../marketplace/pool-validator-reader.mjs';
import {recordVerifiedReceipt} from '../../marketplace/pool-record.mjs';
import {recoverBatch,recoverySlot} from '../../marketplace/pool-recovery.mjs';
import {distribution} from '../../marketplace/pool-sale.mjs';
export async function run(){
 if(location.origin!=='https://nftree.net'||window.top!==window)throw Error('NFTree.net only');
 const passed=[];
 function check(ok,name){if(!ok)throw Error(name);passed.push(name)}
 async function denied(fn,name){try{await fn()}catch{passed.push(name);return}throw Error(name)}
 const digest='Da64RXmgZQDzdUqyi7PD2nJhKTeB3KgHJj9VxZn8q8y4';
 const pin={epoch:1263,sequence:327695371,digest:'9s7eE2FRBf1rw5SiqSp24s2GV3U1fittMsmfE8HqHz4p'};
 const memo=new Map();
 let mode='ok';
 async function source(query,variables){
  if(mode==='offline')throw Error('Outage');
  if(!memo.has(query))memo.set(query,await readMainnet(query,variables));
  const result=structuredClone(memo.get(query));
  const fx=result.data?.transaction?.effects;
  if(fx&&mode==='bad')fx.checkpoint.validatorSignatures.signature='A'.repeat(64);
  if(fx&&mode==='wrong')fx.checkpoint.epoch.epochId++;
  return result;
 }
 const validator=validatorReader(source,pin);
 const sale=await validator.sale(digest);
 check(sale.serial==='1213'&&sale.sequence===327974422,'Archived purchase verified');
 await denied(()=>validatorReader(source).sale(digest),'Current anchor excludes historical sale');
 await denied(()=>validatorReader(source,{...pin,digest:'wrong'}).sale(digest),'Invalid epoch anchor blocked');
 const recent=await readMainnet('{chainIdentifier checkpoint{sequenceNumber digest summaryBcs epoch{epochId} validatorSignatures{signature signersMap}}}',{});
 const tip=await validatorReader(source).verifyCheckpoint(recent.data.checkpoint);
 check(tip.stake>=6667,'Recent checkpoint signed by quorum');
 const live=validatorReader(source);
 const head=await live.preflight();
 check(head.sequence>=tip.sequence,'Recent signed head admitted');
 await denied(()=>live.preflight(()=>head.timeMs+60001),'Stale head blocked');
 await denied(()=>live.preflight(()=>head.timeMs-5001),'Future head blocked');
 await denied(()=>validator.preflight(),'Expired anchor blocks new consent');
 const previous={epoch:1262,sequence:327309873,digest:'6kccGGefRdaAe9cuRNWAmsMXkx4fF8aQVobefa2bTVAB'};
 const rollover=validatorReader(source,previous);
 check((await rollover.sale(digest)).checkpoint===sale.checkpoint,'Signed epoch transition reproduced receipt');
 const broken=validatorReader(async(q,v)=>{
  const response=await source(q,v);
  if(response.data.epoch?.epochId===1263)response.data.epoch.checkpoints.nodes[0].validatorSignatures.signature='A'.repeat(64);
  return response;
 },previous);
 await denied(()=>broken.sale(digest),'Invalid transition blocked');
 await denied(()=>validator.verifyCheckpoint(recent.data.checkpoint),'Out-of-range epoch blocked');
 const recipient='0x'+'b'.repeat(64),at=Date.parse(sale.time),step=300000;
 const review={network:'sui:mainnet',digest,buyer:sale.buyer,pool_id:sale.pool,proof:'fixture',recipient,
  code:'a'.repeat(64),accepted_at:new Date(at-60000),expires_at:new Date(at+60000)};
 const row={...review},start=Math.ceil(+review.expires_at/step)*step;
 const receipts=new Map();
 let inserts=0,lost=false,override={},floor=sale.sequence;
 const db={async query(q,args){
  if(q.includes('statement_timestamp()'))return {rows:[row,row]};
  if(q.startsWith('SELECT * FROM nftree_pool_reviews'))return {rows:[{...review,...override}]};
  if(q.startsWith('INSERT INTO nftree_pool_receipts')){
   if(receipts.has(args[0]))return {rowCount:0};
   receipts.set(args[0],args[3]);inserts++;
   if(lost)throw Error('Response lost after insert');
   return {rowCount:1};
  }
  if(q.startsWith('SELECT payment_digest FROM nftree_pool_receipts'))
   return {rows:receipts.get(args[0])===args[1]?[{payment_digest:null}]:[]};
  throw Error('Unexpected query');
 }};
 const ctx={db,validator,client:{}};
 async function consent(db,client,r,proof){
  if(proof!=='fixture'||r.recipient!==recipient||r.code!==review.code)throw Error('Invalid simulated consent');
 }
 const record=(context,id)=>recordVerifiedReceipt(context,id,floor,consent);
 const batch=n=>{row.at_time=new Date(start+step*n);return recoverBatch(ctx,record)};
 for(const n of [0,1,3,12,72,288])check(recoverySlot(+row.expires_at,start+n*step)===n,'Retry slot '+n);
 mode='offline';
 check((await batch(0)).unresolved===1&&!inserts,'Outage and duplicate candidate held');
 check((await batch(2)).unresolved===0&&!inserts,'Off-schedule attempt skipped');
 mode='bad';
 check((await batch(1)).unresolved===1&&!inserts,'Invalid validator signature held');
 mode='wrong';
 check((await batch(3)).unresolved===1&&!inserts,'Wrong signing epoch held');
 mode='ok';
 floor++;
 check((await batch(12)).unresolved===1&&!inserts,'Before eligibility checkpoint held');
 floor--;
 for(const [name,change] of Object.entries({unsigned:{proof:null},invalid:{proof:'bad'},expired:{expires_at:new Date(at-1)},
  late:{accepted_at:new Date(at)},unbound:{recipient:null},redirect:{recipient:'0x'+'c'.repeat(64)},other:{buyer:recipient}})){
  override=change;
  check((await batch(12)).unresolved===1&&!inserts,name+' review held');
 }
 override={};
 await denied(()=>recoverBatch({...ctx,read:source,witness:source},record),'Mixed policy blocked');
 const both=await Promise.all([batch(12),batch(12)]);
 check(both.reduce((n,b)=>n+b.created,0)===1&&both.reduce((n,b)=>n+b.existing,0)===1&&inserts===1,'Concurrent retries created one receipt');
 const replay=await record(ctx,digest);
 check(!replay.created&&!replay.receipt.payment_digest&&inserts===1,'Replay returned unpaid receipt');
 const referral=distribution(replay.sale,replay.recipient).payments.find(x=>x.leg===2);
 check(referral?.amount==='1000000000'&&referral.address===recipient,'One pending 4% referral in projection');
 receipts.clear();inserts=0;lost=true;
 check((await batch(0)).unresolved===1&&inserts===1,'Lost insert response');
 lost=false;
 check((await batch(1)).existing===1&&inserts===1,'Lost response retry did not duplicate receipt');
 receipts.clear();inserts=0;mode='offline';
 check((await batch(288)).lastAttempt===1&&!inserts,'Unresolved after 24 hours flagged for review');
 return {origin:location.origin,checked:new Date().toISOString(),tip,digest,passed,simulated:'consent, review rows, SQL, outages and clock',requests:memo.size+1};
}
