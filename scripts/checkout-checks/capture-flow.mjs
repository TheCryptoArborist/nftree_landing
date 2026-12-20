// Imported only in the disposable NFTree.net checkout fixture.
import {pilotFingerprint,pairFingerprint} from './public/marketplace/pool-pilot.js';
import assert from 'node:assert/strict';
import {Transaction} from '@mysten/sui/transactions';
import {toBase64} from '@mysten/sui/utils';
import {trackedPurchase} from './src/pool-referral.js';
import partners from './netlify/functions/nftree-partners.mjs';
import {pendingSale} from './public/marketplace/pool-capture.js';

export async function captureFlow({k,ctx,bytes,digest,poolId,recipient,second}){
 const buyer=k.toSuiAddress(),account={address:buyer,chains:['sui:mainnet']};
 const storage=new Map(),actions=[];
 const wallet={accounts:[account],features:{
  'sui:signPersonalMessage':{signPersonalMessage:({message})=>k.signPersonalMessage(message)},
  'sui:signTransaction':{signTransaction:async({transaction})=>{
   const actual=await transaction.build();
   assert.equal(toBase64(actual),bytes);
   return k.signTransaction(actual);
  }}
 }};
 let submissions=0;
 const client={executeTransaction:async({transaction})=>{
  assert.equal(toBase64(transaction),bytes);
  assert.equal(pendingSale(buyer),digest);
  submissions++;
  throw Error('Lost response');
 }};
 const origin='https://nftree.net';
 const request=async body=>partners(new Request(origin+'/.netlify/functions/nftree-partners',{
  method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)
 }),{ip:'isolated-capture'});
 const original=globalThis.fetch;
 let consent;
 const start=target=>trackedPurchase({wallet,account,client,transaction:Transaction.from(bytes),
  review:{buyer,pool:poolId,recipient:target,current:()=>true}});
 try{
  const storageKey='nftree:pool:pending:'+buyer;
  Object.assign(globalThis,{window:{},location:{origin}});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
   getItem:key=>storage.get(key)??null,setItem:(key,val)=>storage.set(key,val),removeItem:key=>storage.delete(key)
  }});
  window.top=window;
  globalThis.fetch=async(path,options)=>{
   assert.equal(path,'/.netlify/functions/nftree-partners');
   const body=JSON.parse(options.body);
   actions.push(body.action);
   if(body.action==='poolConsent')consent=body;
   return request(body);
  };
  const receipt={wallet:buyer,digest,action:'poolReceipt'};
  assert.equal((await request(receipt)).status,403);
  globalThis.fixture.pilot={buyerHash:await pilotFingerprint(buyer),pairHash:await pairFingerprint(buyer,recipient),start:Date.now()-10000,
   end:Date.now()+900000,paused:false,payments:false};
  globalThis.fixture.poolReaders={read:ctx.read,witness:ctx.witness};
  await assert.rejects(start(null),/confirm pool review/);
  assert.equal((await ctx.db.query('SELECT digest FROM nftree_pool_reviews WHERE digest=$1',[digest])).rowCount,0);
  assert.equal(submissions,0);
  // Valid signed consent and real fixture binding, but the invitation names a different pair.
  const approved=globalThis.fixture.pilot.pairHash;
  globalThis.fixture.pilot.pairHash=await pairFingerprint(recipient,buyer);
  await assert.rejects(start(recipient),/confirm pool review/);
  assert.equal((await ctx.db.query('SELECT digest FROM nftree_pool_reviews WHERE digest=$1',[digest])).rowCount,0);
  assert.equal(submissions,0);
  assert.equal(storage.has(storageKey),false);
  globalThis.fixture.pilot.pairHash=approved;
  console.log('POOL PASS wrong pair rolled back before submission');
  const result=await start(recipient);
  assert.equal(result.digest,digest);
  assert.equal(result.tracked,true);
  assert.equal(submissions,1);
  assert.equal(storage.has(storageKey),false);
  assert.deepEqual(actions,['poolConsent','poolConsent','poolConsent','poolReceipt']);
  globalThis.fixture.pilot.paused=true;
  assert.equal((await request(consent)).status,409);
  assert.equal((await request(receipt)).status,200);
  globalThis.fixture.pilot.paused=false;
  assert.equal((await request(consent)).status,409);
  assert.equal((await request(receipt)).status,200);
  assert.equal((await request({...receipt,wallet:recipient})).status,409);
  assert.equal((await ctx.db.query('SELECT digest FROM nftree_pool_receipts WHERE digest=$1',[digest])).rowCount,1);
  await assert.rejects(trackedPurchase({wallet,account,client,transaction:Transaction.from(second.transactionBcs),
   review:{buyer,pool:poolId,recipient,current:()=>true}}),/confirm pool review/);
  assert.equal((await ctx.db.query('SELECT digest FROM nftree_pool_reviews WHERE digest=$1',[second.digest])).rowCount,0);
  assert.equal(submissions,1);
  console.log('POOL PASS single pilot consent and paused receipt recovery');
  console.log('POOL PASS reviewed checkout, rollback, lost response and idempotent receipt');
 }finally{
  globalThis.fetch=original;
  delete globalThis.fixture.pilot;
  delete globalThis.fixture.poolReaders;
  delete globalThis.window;delete globalThis.location;delete globalThis.localStorage;
 }
}
