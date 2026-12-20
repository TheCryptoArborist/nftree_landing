// Read-only evidence checks. A checkpoint digest must come from a separately
// trusted source. Matching bytes alone does not prove validator finality.
import {bcs} from '@mysten/sui/bcs';
import {fromBase64,toBase58,toHex} from '@mysten/sui/utils';
import {blake2b} from '@noble/hashes/blake2.js';
import {inspectSale,receiptQuery} from './pool-sale.mjs';
import {poolPrice,destinations} from '../public/marketplace/allocation.js';
const requireOk=(ok,msg)=>{if(!ok)throw Error(msg)};
const hash=(type,bytes)=>toBase58(blake2b(new Uint8Array([...new TextEncoder().encode(type+'::'),...bytes]),{dkLen:32}));
const entries=bcs.vector(bcs.struct('Entry',{
 tx:bcs.byteVector(),fx:bcs.byteVector(),signatures:bcs.vector(bcs.tuple([bcs.byteVector(),bcs.option(bcs.u64())]))
}));
export const evidenceQuery=receiptQuery.replace('effects{status','effects{effectsBcs effectsDigest status')
 .replace('checkpoint{sequenceNumber digest}','checkpoint{sequenceNumber digest summaryBcs contentDigest contentBcs}')
 .replace('nodes{contents','nodes{eventBcs contents').replace('outputState{version','outputState{objectBcs version');
export function verifyInclusion(tx,anchor){
 const e=tx.effects,c=e.checkpoint;
 requireOk(anchor&&c.digest===anchor.digest&&c.sequenceNumber===anchor.sequence,'Untrusted checkpoint');
 const summary=fromBase64(c.summaryBcs),content=fromBase64(c.contentBcs),raw=fromBase64(e.effectsBcs);
 requireOk(hash('CheckpointSummary',summary)===anchor.digest,'Summary digest');
 const v=new DataView(summary.buffer,summary.byteOffset,summary.length);
 requireOk(v.getBigUint64(8,true)===BigInt(anchor.sequence)&&summary[24]===32&&
  toBase58(summary.slice(25,57))===c.contentDigest&&summary[57]===1&&summary[58]===32&&
  v.getBigUint64(123,true)===BigInt(Date.parse(e.timestamp)),'Checkpoint fields');
 requireOk(hash('CheckpointContents',content)===c.contentDigest,'Contents digest');
 requireOk(content[0]===1,'Expected checkpoint contents V2');
 const rows=entries.parse(content.subarray(1));
 requireOk(rows.every(r=>r.tx.length===32&&r.fx.length===32),'Digest size');
 const match=rows.filter(r=>toBase58(r.tx)===tx.digest);
 requireOk(match.length===1&&toBase58(match[0].fx)===e.effectsDigest,'Effects membership');
 requireOk(hash('TransactionEffects',raw)===e.effectsDigest,'Effects digest');
 const effects=bcs.TransactionEffects.parse(raw).V2;
 requireOk(effects?.transactionDigest===tx.digest&&effects.status.$kind==='Success','Success');
 return effects;
}
export function verifyPoolEvidence(data,digest,anchor){
 const sale=inspectSale(data,digest);
 const fx=verifyInclusion(data.transaction,anchor);
 const event=fromBase64(data.transaction.effects.events.nodes[0].eventBcs);
 requireOk(hash('TransactionEvents',Uint8Array.of(1,...event))===fx.eventsDigest,'Event digest');
 const decoded=bcs.struct('Event',{pkg:bcs.Address,module:bcs.string(),sender:bcs.Address,
  type:bcs.StructTag,contents:bcs.byteVector()}).parse(event);
 const purchase=bcs.struct('NFTPurchased',{item:bcs.Address,number:bcs.u64(),buyer:bcs.Address,
  price:bcs.u64()}).parse(decoded.contents);
 requireOk(decoded.module==='collection'&&decoded.sender===sale.buyer&&decoded.type.name==='NFTPurchased'&&
  decoded.type.module==='collection'&&decoded.type.address+'::collection::NFTPurchased'===
  data.transaction.effects.events.nodes[0].contents.type.repr&&decoded.contents.length===80&&
  purchase.item===sale.item&&purchase.number===String(sale.serial)&&purchase.buyer===sale.buyer&&
  purchase.price===poolPrice,'Purchase evidence');
 const rows=data.transaction.effects.objectChanges.nodes;
 const pool=rows.find(r=>r.address===sale.pool);
 const poolChange=fx.changedObjects.find(([address])=>address===sale.pool)?.[1];
 const write=poolChange?.outputState.ObjectWrite;
 requireOk(write&&write[0]===pool.outputState.digest&&
  poolChange.inputState.Exist?.[0][0]===String(pool.inputState.version)&&
  String(pool.outputState.version)===fx.lamportVersion,'Pool effects');
 const poolBytes=fromBase64(pool.outputState.objectBcs);
 requireOk(hash('Object',poolBytes)===write[0],'Pool object digest');
 const poolObject=bcs.Object.parse(poolBytes),movePool=poolObject.data.Move;
 requireOk(poolObject.previousTransaction===digest&&movePool?.type.Other?.name==='Pool'&&
  movePool.type.Other.module==='collection'&&movePool.type.Other.address===decoded.type.address&&
  '0x'+toHex(movePool.contents.slice(0,32))===sale.pool,'Pool identity');
 for(const [id,owner] of [[sale.coin.objectId,destinations[1]],[sale.item,sale.buyer]]){
  const state=rows.find(r=>r.address===id).outputState;
  const bytes=fromBase64(state.objectBcs);
  const changed=fx.changedObjects.find(([address])=>address===id)?.[1];
  const write=changed?.outputState.ObjectWrite;
  requireOk(write&&write[0]===state.digest&&write[1].AddressOwner===owner&&
   String(state.version)===fx.lamportVersion&&hash('Object',bytes)===state.digest,'Object evidence');
  const obj=bcs.Object.parse(bytes),move=obj.data.Move;
  requireOk(obj.previousTransaction===digest&&obj.owner.AddressOwner===owner&&move?.version===fx.lamportVersion&&
   '0x'+toHex(move.contents.slice(0,32))===id,'Object identity');
  if(id===sale.item)requireOk(move.type.Other?.name==='NFT'&&move.type.Other.module==='collection'&&move.type.Other.address===decoded.type.address,'NFT type');
  if(id===sale.coin.objectId)requireOk(changed.idOperation.$kind==='Created'&&move.type.$kind==='GasCoin'&&
   move.contents.length===40&&bcs.u64().parse(move.contents.slice(32))===poolPrice,'Payment');
 }
 return sale;
}
