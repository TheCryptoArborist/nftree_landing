// Original sales only. The GraphQL clients and launch boundary belong to the
// settlement operator. Neither is supplied by the buyer or the referral link.
import {Transaction,TransactionDataBuilder} from '@mysten/sui/transactions';
import {fromBase64,toBase64} from '@mysten/sui/utils';
import {bcs} from '@mysten/sui/bcs';
import {payouts,poolPrice,destinations} from '../public/marketplace/allocation.js';
import {validWallet} from '../public/marketplace/protocol.js';

export const chain='4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S';
const origin='0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705';
const pkg='0x79459345a7abde29c4763c97c65f8f48b9e9878dc077ea7ab57c0ad7d585c736';
const config='0xe83616020f61f73b30c40fd3f888ed397626afd071bd4666374c306d8e98b06b';
const pools=Object.freeze([
  "0x8cb91464eec7ada1af801a439207647d78de66bc0d4f124d6437091745a0163a",
  "0xedd6b2d96968197bc121ad7bed064a43b5ad7d84cbb8b7c00d8fd78bea3e2e4d",
  "0xed43f2ffb52ef542ea2cfccd0358431923460fec8ef659febda111614e20457a",
  "0xfa7b71037b2a8a6bbe36b6cfbccca629f698c767aeb9dad603a0c655adf4de2a"
]);
const sui='0x'+'2'.padStart(64,'0');
const coinType=sui+'::coin::Coin<'+sui+'::sui::SUI>';
const fund=destinations[1];
const priceBytes=toBase64(bcs.u64().serialize(poolPrice).toBytes());
function check(ok,why){if(!ok)throw Error(why)}
function one(rows,filter){
 const found=rows.filter(filter);
 check(found.length===1,'Missing or ambiguous output');
 return found[0];
}
export function decodePurchase(bytes){
 const raw=fromBase64(bytes);
 const data=Transaction.from(raw).getData();
 const {sender,commands,inputs}=data;
 const split=commands[0]?.SplitCoins,call=commands[1]?.MoveCall;
 check(validWallet(sender)&&sender===data.gasData.owner&&sender!==fund&&
  commands.length===2&&inputs.length===3&&split?.coin.GasCoin===true&&
  split.amounts.length===1&&inputs[split.amounts[0].Input]?.Pure?.bytes===priceBytes&&
  call?.package===pkg&&call.module==='collection'&&call.function==='purchase'&&
  !call.typeArguments.length&&call.arguments.length===3&&
  JSON.stringify(call.arguments[1].NestedResult)==='[0,0]','Unexpected purchase');
 const pool=inputs[call.arguments[0].Input]?.Object?.SharedObject;
 const mint=inputs[call.arguments[2].Input]?.Object?.SharedObject;
 check(pool?.mutable&&pools.includes(pool.objectId)&&mint?.objectId===config,'Unknown pool or configuration');
 return {buyer:sender,pool:pool.objectId,digest:TransactionDataBuilder.getDigestFromBytes(raw)};
}

// Restrict the output selection to the required fields. Historical object
// versions come from transaction effects rather than the current NFT owner.
export const receiptQuery=`query PoolSale($digest:String!){
 chainIdentifier transaction(digest:$digest){digest sender{address} transactionBcs
 effects{status timestamp checkpoint{sequenceNumber digest}
 events(first:2){pageInfo{hasNextPage} nodes{contents{type{repr} json} sender{address}}}
 objectChanges(first:20){pageInfo{hasNextPage} nodes{address inputState{version}
 outputState{version digest owner{... on AddressOwner{address{address}}}
 asMoveObject{contents{type{repr} json}}}}}}}}`;
export function inspectSale(response,digest){
 const {transaction:t,chainIdentifier}=response;
 const e=t?.effects;
 check(chainIdentifier===chain&&e?.status==='SUCCESS'&&t.digest===digest&&
  e.events.pageInfo.hasNextPage===false&&e.events.nodes.length===1&&
  e.objectChanges.pageInfo.hasNextPage===false&&e.checkpoint.digest&&
  Number.isSafeInteger(e.checkpoint.sequenceNumber)&&Number.isFinite(Date.parse(e.timestamp)),'Incomplete sale');
 const sale=decodePurchase(t.transactionBcs);
 const event=e.events.nodes[0],item=event.contents.json;
 check(sale.digest===digest&&t.sender.address===sale.buyer&&event.sender.address===sale.buyer&&
  event.contents.type.repr===origin+'::collection::NFTPurchased'&&
  item.buyer===sale.buyer&&item.price_mist===poolPrice&&validWallet(item.object_id)&&
  /^[0-9]+$/.test(item.number),'Invalid purchase event');
 const rows=e.objectChanges.nodes;
 const pool=one(rows,x=>x.address===sale.pool);
 const contents=x=>x?.outputState?.asMoveObject?.contents;
 const owner=x=>x.outputState?.owner?.address?.address;
 check(pool.inputState&&pool.outputState.version>pool.inputState.version&&
  contents(pool)?.type.repr===origin+'::collection::Pool'&&contents(pool).json.id===sale.pool&&
  Array.isArray(contents(pool).json.nfts)&&!contents(pool).json.nfts.some(n=>n.id===item.object_id),'Pool change missing');
 const nft=one(rows,x=>x.address===item.object_id);
 check(owner(nft)===sale.buyer&&contents(nft)?.type.repr===origin+'::collection::NFT'&&
  contents(nft).json.id===item.object_id&&contents(nft).json.number===item.number,'NFT delivery missing');
 const coin=one(rows,x=>owner(x)===fund);
 check(coin.inputState===null&&validWallet(coin.address)&&contents(coin)?.type.repr===coinType&&
  contents(coin).json.id===coin.address&&contents(coin).json.balance===poolPrice&&
  coin.outputState.digest&&Number.isSafeInteger(coin.outputState.version),'Tree Fund payment missing');
 return {...sale,item:item.object_id,serial:item.number,sequence:e.checkpoint.sequenceNumber,
  checkpoint:e.checkpoint.digest,time:e.timestamp,coin:{objectId:coin.address,
  version:String(coin.outputState.version),digest:coin.outputState.digest}};
}

export async function witnessedSale(read,witness,digest){
 check(read!==witness,'Independent witness required');
 const receipts=await Promise.all([read,witness].map(async provider=>{
  const result=await provider(receiptQuery,{digest});
  check(!result.errors?.length,'Incomplete provider response');
  return inspectSale(result.data,digest);
 }));
 check(JSON.stringify(receipts[0])===JSON.stringify(receipts[1]),'Providers disagree');
 return receipts[0];
}

// A sale coin is consumed at its exact original version. A repeated proposal
// cannot draw from other treasury funds. Never use this coin to pay for gas.
export function distribution(sale,recipient){
 check(recipient===null||validWallet(recipient)&&recipient!==sale.buyer&&recipient!==fund,'Invalid pool beneficiary');
 const legs=payouts(poolPrice,recipient);
 const reserve=legs.find(l=>l.leg===1);
 const payments=legs.filter(l=>l.leg!==1);
 check(reserve.address===fund&&reserve.amount==='1250000000'&&
  payments.reduce((sum,l)=>sum+BigInt(l.amount),0n)===23750000000n,'Unbalanced settlement');
 return {reserve,payments};
}
export function unsignedDistribution(sale,recipient){
 const {payments}=distribution(sale,recipient);
 const tx=new Transaction();
 tx.setSender(fund);
 tx.setGasPayment([]);
 const parts=tx.splitCoins(tx.objectRef(sale.coin),payments.map(l=>tx.pure.u64(l.amount)));
 payments.forEach((l,i)=>tx.transferObjects([parts[i]],tx.pure.address(l.address)));
 return tx;
}

// Use the exact planned input version and only the reviewed transfer commands.
// No gas coin substitution, merged proceeds, partial batches or extra transfers.
export function inspectDistribution(response,digest,sale,recipient){
 const t=response.transaction,e=t?.effects;
 check(response.chainIdentifier===chain&&t.digest===digest&&t.sender.address===fund&&
  e.status==='SUCCESS'&&e.checkpoint.sequenceNumber>sale.sequence&&e.checkpoint.digest&&
  Date.parse(e.timestamp)>=Date.parse(sale.time)&&e.objectChanges.pageInfo.hasNextPage===false&&
  e.events.nodes.length===0&&e.events.pageInfo.hasNextPage===false,'Incomplete payout');
 const raw=fromBase64(t.transactionBcs);
 const data=Transaction.from(raw).getData();
 const planned=unsignedDistribution(sale,recipient).getData();
 const kind=x=>toBase64(TransactionDataBuilder.restore(x).build({onlyTransactionKind:true}));
 check(TransactionDataBuilder.getDigestFromBytes(raw)===digest&&data.sender===fund&&
  data.gasData.owner===fund&&data.gasData.payment?.length===0&&
  kind(data)===kind(planned),'Unexpected payout transaction');
 const rows=e.objectChanges.nodes;
 const money=rows.filter(x=>x.outputState?.asMoveObject?.contents?.type.repr===coinType);
 const {payments,reserve}=distribution(sale,recipient);
 check(money.length===payments.length+1&&new Set(money.map(x=>x.address)).size===money.length,'Missing payout outputs');
 const retained=one(money,x=>x.address===sale.coin.objectId);
 check(String(retained.inputState?.version)===sale.coin.version&&
  retained.outputState.owner.address.address===fund&&
  retained.outputState.asMoveObject.contents.json.balance===reserve.amount,'Invalid reserve');
 const remaining=money.filter(x=>x!==retained);
 for(const leg of payments){
  const i=remaining.findIndex(x=>x.inputState===null&&x.outputState.owner.address.address===leg.address&&
   x.outputState.asMoveObject.contents.json.balance===leg.amount);
  check(i>=0,'Missing payout leg');
  remaining.splice(i,1);
 }
 return {digest,checkpoint:e.checkpoint.digest,time:e.timestamp};
}
