import assert from 'node:assert/strict';
import {rehearse,competingClaim,verifyHistory} from './pool-migration.mjs';
import {Transaction} from '@mysten/sui/transactions';
import {toBase64} from '@mysten/sui/utils';
import {prepare,accept,reconcilePool,confirmPayment} from './marketplace/pool-service.mjs';
import {chain,inspectSale,distribution} from './marketplace/pool-sale.mjs';
const origin='0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705';
const pkg='0x79459345a7abde29c4763c97c65f8f48b9e9878dc077ea7ab57c0ad7d585c736';
const config='0xe83616020f61f73b30c40fd3f888ed397626afd071bd4666374c306d8e98b06b';
const poolId='0x8cb91464eec7ada1af801a439207647d78de66bc0d4f124d6437091745a0163a';
const fund='0x956624f2fbbdf16bb5e334b550efd975ff7677e34bbd4e18cb6f485756af6c08';
const sui='0x'+'2'.padStart(64,'0');
const coinType=sui+'::coin::Coin<'+sui+'::sui::SUI>';
const page=nodes=>({nodes,pageInfo:{hasNextPage:false}});
const output=(address,owner,type,props,inputState=null)=>({address,inputState,outputState:{
 version:22,digest:'11111111111111111111111111111111',owner:{address:{address:owner}},
 asMoveObject:{contents:{type:{repr:type},json:{id:address,...props}}}}});
let nonce=1;
async function encode(tx){
 tx.setGasPayment([]);tx.setGasBudget(4000000);tx.setGasPrice(100);
 tx.setExpiration({ValidDuring:{minEpoch:'1',maxEpoch:'2',minTimestamp:null,maxTimestamp:null,chain,nonce:nonce++}});
 return {transactionBcs:toBase64(await tx.build()),digest:await tx.getDigest(),sender:{address:tx.getData().sender}};
}
async function purchase(buyer,id){
 const tx=new Transaction();
 tx.setSender(buyer);
 const shared=(objectId,mutable)=>tx.sharedObjectRef({objectId,initialSharedVersion:'1',mutable});
 const [coin]=tx.splitCoins(tx.gas,[tx.pure.u64('25000000000')]);
 tx.moveCall({target:pkg+'::collection::purchase',arguments:[shared(poolId,true),coin,shared(config,false)]});
 const item=id();
 const event={sender:{address:buyer},contents:{type:{repr:origin+'::collection::NFTPurchased'},
  json:{object_id:item,buyer,number:'12',price_mist:'25000000000'}}};
 const outputs=[output(poolId,null,origin+'::collection::Pool',{nfts:[]},{version:20}),
  output(item,buyer,origin+'::collection::NFT',{number:'12'}),output(id(),fund,coinType,{balance:'25000000000'})];
 return {chainIdentifier:chain,transaction:{...await encode(tx),effects:{status:'SUCCESS',
  checkpoint:{sequenceNumber:101,digest:'fixture'},timestamp:new Date(Date.now()+30000).toISOString(),
  events:page([event]),objectChanges:page(outputs)}}};
}
export async function poolChecks({db,client,buyer,secondary,ref,sign,key,id,count,pending}){
 await rehearse(db);
 const start=await count();
 let previous;
 for(const k of [buyer,secondary,key()]){
  const wallet=k.toSuiAddress(),recipient=k===buyer||k===secondary?ref.toSuiAddress():null;
  const d=await purchase(wallet,id), {digest,transactionBcs:bytes}=d.transaction;
  if(!recipient)previous={key:k,digest,next:async()=>prepare(db,client,
    (await purchase(wallet,id)).transaction.transactionBcs,wallet)};
  const ctx={db,client,read:async()=>({data:d}),witness:async()=>({data:structuredClone(d)})};
  await assert.rejects(prepare(db,client,bytes,id()));
  if(k===secondary){
   const {captureFlow}=await import('./capture-flow.mjs');
   const second=(await purchase(wallet,id)).transaction;
   await captureFlow({k,ctx,bytes,digest,poolId,recipient,second});
  }else{
  const review=await prepare(db,client,bytes,wallet);
  assert.equal(review.recipient,recipient);
  await assert.rejects(accept(db,client,digest,await sign(ref,review.message)));
  const proof=await sign(k,review.message);
  await accept(db,client,digest,proof);
  await assert.rejects(accept(db,client,digest,proof));
  }
  const mismatch=structuredClone(d);
  mismatch.transaction.effects.checkpoint.digest='different';
  await assert.rejects(reconcilePool({...ctx,witness:async()=>({data:mismatch})},digest));
  const e=d.transaction.effects;
  const time=e.timestamp;
  e.timestamp=new Date(0).toISOString();
  await assert.rejects(reconcilePool(ctx,digest));
  e.timestamp=time;
  if(k===buyer){
   const {recoveryDb}=await import('./recovery-db.mjs');
   await recoveryDb(ctx,digest,d);
  }
  if(k===buyer)await competingClaim(db,inspectSale(d,digest),id);
  const proposals=await Promise.all([reconcilePool(ctx,digest),reconcilePool(ctx,digest)]);
  assert.equal(proposals.filter(x=>x.created).length,k===secondary?0:1);
  await pending(digest);
  const sale=inspectSale(d,digest), {reserve,payments}=distribution(sale,recipient);
  assert.equal(reserve.amount,'1250000000');
  assert.deepEqual(payments.map(p=>p.amount),recipient
   ?['20000000000','1000000000','1375000000','1375000000']
   :['20000000000','1875000000','1875000000']);
  if(recipient) assert.equal(payments[1].address,recipient);
  assert.equal((await db.query('SELECT count(*) AS n FROM nftree_referral_commissions WHERE transaction_id=$1',[digest])).rows[0].n,'0');
  const rows=[output(sale.coin.objectId,fund,coinType,{balance:reserve.amount},{version:22}),
   ...payments.map(l=>output(id(),l.address,coinType,{balance:l.amount}))];
  rows[0].outputState.version=23;
  const paid={chainIdentifier:chain,transaction:{...await encode(proposals[0].transaction),
   effects:{status:'SUCCESS',checkpoint:{sequenceNumber:102,digest:'paid'},timestamp:time,
    events:page([]),objectChanges:page(rows)}}};
  const receipt=paid.transaction.digest;
  if(recipient)await assert.rejects(db.query(`UPDATE nftree_pool_receipts
    SET payment_digest=$1,settled_at=$2 WHERE digest=$3`,[receipt,time,digest]),/inconsistent referral payment/);
  ctx.read=async(_q,v)=>({data:v.digest===digest?d:paid});
  ctx.witness=async(q,v)=>structuredClone(await ctx.read(q,v));
  const before=await count();
  const amount=rows[1].outputState.asMoveObject.contents.json;
  amount.balance='1';
  await assert.rejects(confirmPayment(ctx,digest,receipt));
  assert.equal(await count(),before);
  amount.balance='20000000000';
  await Promise.all([confirmPayment(ctx,digest,receipt),confirmPayment(ctx,digest,receipt)]);
  assert.equal(await count(),before+(recipient?1:0));
  await assert.rejects(confirmPayment(ctx,digest,'other'));
  const credits=await db.query('SELECT recipient,amount_atomic::text AS amount FROM nftree_referral_commissions WHERE transaction_id=$1',[digest]);
  assert.deepEqual(credits.rows,recipient?[{recipient,amount:'1000000000'}]:[]);
  console.log('POOL PASS',k===buyer?'permanent':k===secondary?'linked':'direct',
    'commission MIST',credits.rows[0]?.amount??'0','invalid and duplicate payments blocked');
 }
 await verifyHistory(db);
 assert.equal(await count(),start+2);
 console.log('Pool sale tests passed for permanent, linked and direct wallets');
 return previous;
}
