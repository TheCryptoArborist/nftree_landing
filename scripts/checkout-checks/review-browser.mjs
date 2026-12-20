// NFTree.net in-memory fixtures. Only the database responses are simulated.
import {ledgerSnapshot,unresolvedReviews} from '../../marketplace/pool-dashboard.mjs';
import {projectAdmin,destinations} from '../../public/marketplace/payout-proof.js';
import {reviewCases} from '../../public/marketplace/settlements/manual-review.js';
export async function run(){
 if(location.origin!=='https://nftree.net'||window.top!==window)throw Error('Wrong origin');
 const checks=[];
 const ok=(v,m)=>{if(!v)throw Error(m);checks.push(m)};
 const wallet=c=>'0x'+c.repeat(64);
 const now=Date.now(),at=ms=>new Date(now-ms).toISOString();
 const row={buyer:wallet('a'),recipient:wallet('b'),pool_id:wallet('c'),digest:'A'.repeat(44),
  accepted_at:at(120000),expires_at:at(10000),proof:'secret',nonce:'secret'};
 let reads=0;
 const db={query:async q=>{reads++;if(!q.startsWith('SELECT '))throw Error('Non-SELECT');return {rows:[row]}}};
 for(const fn of [unresolvedReviews,ledgerSnapshot]){
  let denied=false;
  try{await fn(db,wallet('d'))}catch(e){denied=e.message.startsWith('Unauthorized')}
  ok(denied&&reads===0,'Unauthorized '+fn.name+' denied before query');
 }
 for(const who of [projectAdmin,destinations[1]]){
  const rows=await unresolvedReviews(db,who);
  ok(rows.length===1&&!JSON.stringify(rows).includes('secret'),'Private proof omitted for '+(who===projectAdmin?'admin':'fund'));
 }
 const r={...row,item:wallet('d'),coin:wallet('e'),payment_digest:'B'.repeat(44),settled_at:at(100),
  transaction_id:row.digest,credited:row.recipient,code:'x',credited_code:'x',amount:'1000000000',asset:'0x2::sui::SUI',decimals:9};
 r.sale={buyer:r.buyer,digest:r.digest,pool:r.pool_id,item:r.item,coin:{objectId:r.coin},serial:'111',time:at(60000)};
 for(const [change,issue] of [[{},null],[{amount:'1'},'amount'],[{credited:wallet('e')},'recipient'],
  [{transaction_id:null},'missing after'],[{settled_at:null},'date'],[{payment_digest:null,settled_at:null},'before settlement']]){
  const snapshot=await ledgerSnapshot({query:async q=>({rows:q.includes('to_regclass')?[{reviews:true,receipts:true}]:[{...r,...change}]})},projectAdmin);
  const cases=reviewCases({...snapshot,unresolved:[]});
  ok(issue?cases.length===1&&cases[0].issue.includes(issue):!cases.length,issue||'Verified payment excluded');
 }
 return checks;
}
