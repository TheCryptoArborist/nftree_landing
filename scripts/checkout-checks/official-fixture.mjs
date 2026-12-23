import assert from 'node:assert/strict';
import {privateWorker} from '../../marketplace/r2a-runtime.mjs';
import {chain} from '../../marketplace/pool-sale.mjs';
import {payouts} from '../../public/marketplace/allocation.js';

import {buildDraft} from '../../src/shop-purchase.js';
import {moduleName} from '../../public/marketplace/paused-listing.js';
import {encode,output,page} from './auto-pool-fixture.mjs';
import {allocation} from '../../public/marketplace/allocation.js';
import {fromHex} from '@mysten/sui/utils';
export async function officialTrial(pool,pins,{terms:sale,signature},mode){
 const {tx}=await buildDraft(pins,sale.buyer,sale,fromHex(signature));
 const raw=await encode(tx),digest=raw.digest;
 const split=allocation(sale.price,sale.recipient!==null);
 const event=(type,json)=>({sender:raw.sender,contents:{type:{repr:moduleName+type},json}});
 const {market,listing,original,buyer,revision,price,recipient}=sale;
 const events=[event('Sale',{market,listing,original,buyer,revision,price,recipient,commission:split.referral,
   treasury:split.treasury,fund:split.donation,each_developer:split.developer}),
   ...payouts(price,recipient).map(({leg,address,amount})=>event('Payout',{listing,leg,recipient:address,amount}))];
 const nft='0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
 const receipt={chainIdentifier:chain,transaction:{...raw,effects:{status:'SUCCESS',
  timestamp:new Date(sale.expires-1000).toISOString(),checkpoint:{sequenceNumber:12,digest:'fixture'},
  events:page(events),objectChanges:page([output(original,buyer,nft,{number:'2501'}),
   {address:listing,inputState:{version:1},outputState:null}])}}};
 const check=(a,b=a)=>privateWorker({pool,pins,read:async()=>({data:a}),witness:async()=>({data:b})}).reconcileOfficial(digest);
 const count=async table=>(await pool.query('SELECT count(*)::int n FROM '+table,[digest])).rows[0].n;
 const credits=()=>count('public.nftree_referral_commissions WHERE transaction_id=$1');
 const sales=()=>count('public.nftree_verified_sales WHERE digest=$1');
 for(const change of [
  r=>r.chainIdentifier='other',r=>r.transaction.transactionBcs='AA==',
  r=>r.transaction.effects.status='FAILURE',r=>r.transaction.effects.events.nodes.pop(),
  r=>r.transaction.effects.events.nodes[0].contents.json.price='1',
  r=>r.transaction.effects.events.nodes[1].contents.json.amount='1',
  r=>r.transaction.effects.timestamp=new Date(sale.expires).toISOString(),
  r=>r.transaction.effects.objectChanges.nodes[0].outputState.owner.address.address=listing,
  r=>r.transaction.effects.objectChanges.pageInfo.hasNextPage=true]){
   const bad=structuredClone(receipt);change(bad);
   await assert.rejects(()=>check(bad));
 }
 const different=structuredClone(receipt);different.transaction.effects.checkpoint.digest='other';
 await assert.rejects(()=>check(receipt,different));
 assert.equal(await credits(),0);
 assert.equal(await sales(),0);
 if(mode==='referred'){
  const outcomes=await Promise.all([check(receipt),check(receipt)]);
  assert.deepEqual(outcomes.sort(),['already-recorded','recorded']);
  assert.equal((await pool.query('SELECT amount_atomic FROM nftree_referral_commissions WHERE transaction_id=$1',[digest])).rows[0].amount_atomic,'1000000000');
  assert.equal(await credits(),1);
  assert.equal(await sales(),1);
  assert.equal((await pool.query('SELECT item FROM nftree_sold_originals WHERE item=$1',[original])).rowCount,1);
  await assert.rejects(()=>pool.query('UPDATE nftree_verified_sales SET buyer=buyer WHERE digest=$1',[digest]),/permission denied/);
  await assert.rejects(()=>pool.query('UPDATE nftree_official_quotes SET terms=terms'),/permission denied/);
  return 'one credited sale, concurrent replay deduplicated';
 }
 // All fixtures use the same official item. A different digest may never sell it twice.
 await assert.rejects(()=>check(receipt),err=>err.code==='23505');
 assert.equal(await credits(),0);
 assert.equal(await sales(),0);
 return 'repeat listing refused';
}
