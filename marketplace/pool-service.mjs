// Receipt capture and treasury settlement are separate operations.
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {createHash,randomBytes} from 'node:crypto';
import {verifyEnrollment} from './checkout.mjs';
import {decodePurchase,distribution,witnessedSale,unsignedDistribution} from './pool-sale.mjs';
import {suiLinkSeed} from '../public/marketplace/protocol.js';

const firstCheckpoint=null; // Set only in a reviewed launch release.
export const trackingReady=()=>Number.isSafeInteger(firstCheckpoint)&&firstCheckpoint>0;
function ensure(v){if(!v)throw Error('Hold pool purchase for review')}
export async function binding(db,client,buyer){
 const {rows}=await db.query(`SELECT t.code,t.permanent,w.address,a.wallet FROM nftree_effective_bindings t
 LEFT JOIN nftree_referral_wallets w USING(network,code) LEFT JOIN nftree_affiliates a USING(code)
 WHERE t.network='sui:mainnet' AND t.buyer=$1`,[buyer]);
 if(!rows.length)return {code:null,recipient:null};
 const {code,permanent,address,wallet}=rows[0];
 // Do not silently convert a 30-day registration into a permanent one or drop it.
 ensure(rows.length===1&&permanent&&address&&address===wallet&&address!==buyer&&
  createHash('sha256').update(suiLinkSeed(address)).digest('hex')===code);
 await verifyEnrollment(db,client,buyer,code,address);
 return {code,recipient:address};
}
import {poolConsent as consent} from './pool-consent.mjs';
export async function prepare(db,client,bytes,expectedBuyer,terms){
 const sale=decodePurchase(bytes);
 ensure(sale.buyer===expectedBuyer);
 const {code,recipient}=await binding(db,client,sale.buyer);
 const plan=distribution(sale,recipient);
 const {rows:[r]}=await db.query(`INSERT INTO nftree_pool_reviews
 (digest,nonce,buyer,pool_id,code,recipient,expires_at)
 VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::timestamptz,clock_timestamp()+interval '2 minutes'))
 ON CONFLICT(digest) DO NOTHING RETURNING *`,
 [sale.digest,terms?.nonce??randomBytes(32).toString('hex'),sale.buyer,sale.pool,code,recipient,terms?.expires??null]);
 ensure(r);
 return {digest:r.digest,nonce:r.nonce,expires:r.expires_at.toISOString(),recipient,message:consent(r),plan};
}
async function verify(db,client,r,proof){
 const b=await binding(db,client,r.buyer);
 ensure(b.code===r.code&&b.recipient===r.recipient&&
  await isValidPersonalMessageSignature(new TextEncoder().encode(consent(r)),proof,{address:r.buyer,client}));
}
export async function accept(db,client,digest,proof){
 const {rows:[r]}=await db.query('SELECT * FROM nftree_pool_reviews WHERE digest=$1 AND proof IS NULL',[digest]);
 ensure(r);
 await verify(db,client,r,proof);
 const result=await db.query(`UPDATE nftree_pool_reviews SET proof=$2,accepted_at=clock_timestamp()
 WHERE digest=$1 AND proof IS NULL AND expires_at>clock_timestamp()
 AND (SELECT code FROM nftree_effective_bindings WHERE network='sui:mainnet' AND buyer=$3)
 IS NOT DISTINCT FROM $4::text`,[digest,proof,r.buyer,r.code]);
 ensure(result.rowCount===1);
 return {digest};
}
export async function recordPoolSale({db,client,read,witness},digest){
 ensure(Number.isSafeInteger(firstCheckpoint)&&firstCheckpoint>0);
 const sale=await witnessedSale(read,witness,digest);
 const {rows:[r]}=await db.query('SELECT * FROM nftree_pool_reviews WHERE digest=$1',[digest]);
 ensure(sale.sequence>=firstCheckpoint&&r?.proof&&r.buyer===sale.buyer&&r.pool_id===sale.pool&&
  +r.accepted_at<Date.parse(sale.time)&&Date.parse(sale.time)<=+r.expires_at);
 await verify(db,client,r,r.proof);
 const result=await db.query(`INSERT INTO nftree_pool_receipts(digest,item,coin,sale)
 VALUES($1,$2,$3,$4::jsonb) ON CONFLICT(digest) DO NOTHING`,
 [digest,sale.item,sale.coin.objectId,JSON.stringify(sale)]);
 const {rows:[receipt]}=await db.query(`SELECT payment_digest FROM nftree_pool_receipts
 WHERE digest=$1 AND sale=$2::jsonb`,[digest,JSON.stringify(sale)]);
 ensure(receipt);
 return {sale,receipt,recipient:r.recipient,created:result.rowCount===1};
}

export async function reconcilePool(ctx,digest){
 const {sale,receipt,recipient,created}=await recordPoolSale(ctx,digest);
 if(receipt.payment_digest)return {state:'settled',digest:receipt.payment_digest};
 return {state:'awaiting treasury review',created,
  plan:distribution(sale,recipient),transaction:unsignedDistribution(sale,recipient)};
}

import {receiptQuery,inspectDistribution} from './pool-sale.mjs';
export async function confirmPayment(ctx,digest,payment){
 const {db,read,witness}=ctx;
 const proposal=await reconcilePool(ctx,digest);
 if(proposal.state==='settled'){ensure(proposal.digest===payment);return proposal}
 const {rows:[r]}=await db.query(`SELECT sale,recipient FROM nftree_pool_receipts
 JOIN nftree_pool_reviews USING(digest) WHERE digest=$1`,[digest]);
 const [a,b]=await Promise.all([read,witness].map(async provider=>{
  const result=await provider(receiptQuery,{digest:payment});
  ensure(!result.errors?.length);
  return inspectDistribution(result.data,payment,r.sale,r.recipient);
 }));
 ensure(JSON.stringify(a)===JSON.stringify(b));
 // Pending receipts never contribute to verified earnings.
 await db.query(`WITH paid AS (
 UPDATE nftree_pool_receipts SET payment_digest=$2,settled_at=$3
 WHERE digest=$1 AND payment_digest IS NULL AND sale=$4::jsonb RETURNING digest,settled_at)
 INSERT INTO nftree_referral_commissions
 (network,transaction_id,event_index,code,recipient,asset,decimals,amount_atomic,settled_at)
 SELECT network,digest,0,code,recipient,'0x2::sui::SUI',9,1000000000,settled_at
 FROM paid JOIN nftree_pool_reviews USING(digest) WHERE recipient IS NOT NULL`,
 [digest,payment,a.time,JSON.stringify(r.sale)]);
 const {rows:[saved]}=await db.query('SELECT payment_digest FROM nftree_pool_receipts WHERE digest=$1',[digest]);
 ensure(saved?.payment_digest===payment);
 return {state:'settled',digest:payment};
}
