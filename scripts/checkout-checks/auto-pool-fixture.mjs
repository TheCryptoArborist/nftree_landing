import {Transaction} from '@mysten/sui/transactions';
import {toBase64} from '@mysten/sui/utils';
import {chain} from '../../marketplace/pool-sale.mjs';
import {preparePool,reconcilePoolReferral} from '../../marketplace/automatic-pool.mjs';
import assert from 'node:assert/strict';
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
export async function simulatePool({pool,snapshot,buyer,invite}){
 const wallet=buyer;
 let seq=42;
 const receipt=await purchase(buyer,()=> '0x'+(++seq).toString(16).padStart(64,'0'));
 const {transactionBcs:bytes,digest}=receipt.transaction;
 let saved,record,refusals=0;
 const context={db:await pool.connect(),snapshot:async w=>({...await snapshot(w),time:Date.now()}),
   authenticate:()=>({buyer:wallet,network:'sui:mainnet',expires:Date.now()+30000}),
   saveOnce:terms=>{if(saved)return false;saved=terms;return true}};
 const {terms}=await preparePool(context,bytes,invite);
 const reject=async fn=>{await assert.rejects(fn);refusals++};
 await reject(()=>preparePool(context,bytes,invite));
 await reject(()=>preparePool({...context,authenticate:()=>null},bytes,invite));
 const reader=data=>async()=>({data});
 const ops={load:()=>saved,read:reader(receipt),witness:reader(receipt),
   recordOnce:entry=>{if(record)return false;record=entry;return true}};
 const settle=(changes={})=>reconcilePoolReferral({...ops,...changes},digest);
 for(const change of [
   r=>r.chainIdentifier='wrong',
   r=>r.transaction.effects.status='FAILURE',
   r=>r.transaction.effects.events.nodes[0].contents.json.price_mist='1',
   r=>r.transaction.effects.events.nodes[0].contents.type.repr='tradeport::marketplace::Sale',
   r=>r.transaction.effects.objectChanges.nodes[1].outputState.owner.address.address=fund,
   r=>r.transaction.effects.objectChanges.nodes[2].outputState.asMoveObject.contents.json.balance='1',
   r=>r.transaction.effects.timestamp=new Date(saved.expires+1).toISOString()
 ]){
   const bad=structuredClone(receipt);change(bad);
   await reject(()=>settle({read:reader(bad),witness:reader(bad)}));
 }
 await reject(()=>settle({read:ops.witness}));
 const other=structuredClone(receipt);other.transaction.effects.checkpoint.digest='different';
 await reject(()=>settle({witness:reader(other)}));
 assert(!record&&await settle()&&!await settle());
 assert.equal(record.status,'pending-treasury-settlement');
 const amount=record.plan.payments.find(p=>p.leg===2)?.amount??'0';
 assert.equal(amount,terms.recipient?'1000000000':'0');
 return {terms,amount,refusals,records:1,status:record.status};
}
export {purchase,encode,output,coinType,page,fund};
