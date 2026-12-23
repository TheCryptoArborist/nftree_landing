// Read final transaction effects. Never infer the buyer from the current owner.
import {Transaction,TransactionDataBuilder} from '@mysten/sui/transactions';
import {fromBase64} from '@mysten/sui/utils';
import {createHash} from 'node:crypto';
import {moduleName,id,listing} from '../public/marketplace/paused-listing.js';
import {allocation} from '../public/marketplace/allocation.js';
import {chain,receiptQuery} from './pool-sale.mjs';

export const officialQuery=receiptQuery.replace('PoolSale','OfficialSale').replace('events(first:2)','events(first:8)');
export const kindId=bytes=>createHash('sha256').update(bytes).digest('hex');
const nftType='0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
const check=ok=>{if(!ok)throw Error('Hold official receipt')};
function only(rows,predicate){
 const matches=rows.filter(predicate);
 check(matches.length===1);
 return matches[0];
}
export async function readOfficial(pool,provider,digest){
 const {data,errors}=await provider(officialQuery,{digest});
 const tx=data?.transaction,fx=tx?.effects;
 check(!errors?.length&&data?.chainIdentifier===chain&&tx?.digest===digest&&fx?.status==='SUCCESS'&&
   fx.checkpoint?.digest&&Number.isSafeInteger(fx.checkpoint.sequenceNumber)&&
   fx.events.pageInfo.hasNextPage===false&&fx.objectChanges.pageInfo.hasNextPage===false);
 const bytes=fromBase64(tx.transactionBcs);
 check(TransactionDataBuilder.getDigestFromBytes(bytes)===digest);
 const body=Transaction.from(bytes).getData();
 const kind=TransactionDataBuilder.restore(body).build({onlyTransactionKind:true});
 const {rows:[quote]}=await pool.query('SELECT * FROM public.nftree_official_quotes WHERE kind_hash=$1',[kindId(kind)]);
 const order=quote?.terms;
 check(order&&body.sender===order.buyer&&tx.sender.address===order.buyer);
 const events=fx.events.nodes;
 check(events.every(e=>e.sender.address===order.buyer));
 const event=only(events,e=>e.contents.type.repr===moduleName+'Sale').contents.json;
 for(const field of ['buyer','market','listing','original','revision','price','recipient'])check(order[field]===event[field]);
 const split=allocation(order.price,order.recipient!==null);
 check(event.treasury===split.treasury&&event.fund===split.donation&&
   event.commission===split.referral&&event.each_developer===split.developer);
 const payouts=events.filter(e=>e.contents.type.repr===moduleName+'Payout').map(e=>e.contents.json);
 check(events.length===payouts.length+1);
 const changes=fx.objectChanges.nodes;
 const delivery=only(changes,o=>o.address===id).outputState;
 const removed=only(changes,o=>o.address===listing);
 check(removed.inputState&&removed.outputState===null&&delivery?.owner?.address?.address===order.buyer&&
   delivery.asMoveObject.contents.type.repr===nftType&&delivery.asMoveObject.contents.json.id===id);
 return {digest,source:'official',chain,packageId:quote.package_id,checkpoint:fx.checkpoint.sequenceNumber,
   checkpointDigest:fx.checkpoint.digest,time:Date.parse(fx.timestamp),finalized:true,success:true,
   sale:order,paid:event.price,deliveredTo:delivery.owner.address.address,deliveredId:id,payouts};
}
