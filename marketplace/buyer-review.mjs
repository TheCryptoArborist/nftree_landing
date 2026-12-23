import {deriveDynamicFieldID} from '@mysten/sui/utils';
import {verifiedMember} from './dual-binding.mjs';
import {market,listing,moduleName,listingFields,validateListing} from '../public/marketplace/paused-listing.js';
import {allocation} from '../public/marketplace/allocation.js';
import {validWallet,SUI_NETWORK} from '../public/marketplace/protocol.js';
import {reviewMessage} from '../public/marketplace/buyer-review.js';

const members='0x159a4e1964969e0fde89db5a18d7aeb026530cbb8ef1b10210144d798e24af05';
const pending='0x3fe6404a5e914cdb092a42d30ef7b8d465acf0f4358422ae9af4890bc77ea101';
const requireValid=ok=>{if(!ok)throw Error('Review unavailable')};

// Query all parties and the original listing at one Sui checkpoint.
export async function snapshot(buyer,proof){
  const keys={buyer:[members,buyer],pending:[pending,buyer]};
  if(proof){
    keys.root=[members,proof.root];
    keys.referrer=[members,proof.recipient];
  }
  const fields=Object.entries(keys).map(([alias,[table,address]])=>{
    const key=deriveDynamicFieldID(table,'address',Buffer.from(address.slice(2),'hex'));
    return `${alias}:object(address:"${key}"){address owner{...on ObjectOwner{address{address}}}
      asMoveObject{contents{type{repr} json}}}`;
  });
  const query=`query Buyer2501($market:SuiAddress!,$listing:SuiAddress!){
    chainIdentifier checkpoint{sequenceNumber timestamp query{${listingFields} ${fields.join('\n')}}}
  }`;
  const response=await fetch('https://graphql.mainnet.sui.io/graphql',{
    method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(9000),
    headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables:{market,listing}})
  });
  requireValid(response.ok);
  const payload=await response.json();
  const item=validateListing(payload);
  const cp=payload.data.checkpoint, state=cp.query.market.asMoveObject.contents.json;
  requireValid(Number.isSafeInteger(cp.sequenceNumber) && cp.sequenceNumber>0);
  requireValid(state.members.id===members && state.pending.id===pending && state.resume_until==='0' &&
    state.admitted.size==='1' && state.plans.size==='0' && item.price==='25000000000');
  const rows={};
  for(const [alias,[table,address]] of Object.entries(keys)){
    const obj=cp.query[alias];
    if(obj===null){rows[alias]=null; continue;}
    const c=obj.asMoveObject.contents;
    requireValid(obj.address===deriveDynamicFieldID(table,'address',Buffer.from(address.slice(2),'hex')) &&
      BigInt(alias==='pending'?state.pending.size:state.members.size)>0n &&
      obj.owner.address.address===table && c.json.id===obj.address && c.json.name===address &&
      c.type.repr.endsWith('::dynamic_field::Field<address,'+moduleName+(alias==='pending'?'Nomination':'Member')+'>'));
    const value=c.json.value;
    requireValid(value && (alias==='pending' || (validWallet(value.root) &&
      (value.recipient===null || validWallet(value.recipient)))));
    rows[alias]=value;
  }
  return {state,rows,item,time:Date.parse(cp.timestamp),checkpoint:cp.sequenceNumber};
}

export async function referral(pool,client,buyer){
  const db=await pool.connect();
  try{
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const {rows}=await db.query("SELECT permanent FROM nftree_effective_bindings WHERE network='sui:mainnet' AND buyer=$1",[buyer]);
    if(!rows.length)return null;
    requireValid(rows.length===1 && rows[0].permanent===true);
    const proof=await verifiedMember(db,client,buyer);
    requireValid(BigInt(proof.root)!==0n);
    return proof;
  } finally {
    try {await db.query('ROLLBACK');} finally {db.release();}
  }
}

export async function buyerReview(input,verify,getPool,client,offer){
  const {wallet,nonce,signature}=input;
  requireValid(typeof signature==='string' && signature.length<=10000 &&
    await verify(reviewMessage(input),signature,wallet));
  const proof=await referral(getPool(),client,wallet);
  const view=await snapshot(wallet,proof);
  const {rows,item,time,checkpoint}=view;
  let status='hold', recipient=null, expires=Math.min(input.expires,time+60000);
  const member=rows.buyer;
  if(!member)status=proof?'referralPending':'pending';
  else if(!rows.pending && proof && member.root===proof.root && member.recipient===proof.recipient &&
    rows.root?.root===proof.root && rows.root.recipient===proof.recipient &&
    rows.referrer?.root!==proof.root){
    status='referred';
    recipient=proof.recipient;
  } else if(!proof && !rows.pending && member.root===wallet && member.recipient===null &&
    /^[0-9]{1,16}$/.test(member.until) && Number.isSafeInteger(Number(member.until)) &&
    Number(member.until)>Math.max(time,Date.now())){
    status='direct';
    expires=Math.min(expires,Number(member.until));
  }
  requireValid(expires>Date.now());
  return {network:SUI_NETWORK,market,listing,id:item.id,price:item.price,revision:'1',generation:view.state.generation,
    buyer:wallet,nonce,expires,checkpoint,offer:view.state.generation==="1" && status==="referralPending"?offer?.(wallet,proof,view):null,paused:true,payments:false,status,recipient,
    split:['direct','referred'].includes(status)?allocation(item.price,status==='referred'):null};
}
