import {poolPrice} from '../public/marketplace/allocation.js';
import {recordSale} from './verified-sales.mjs';
// Private worker. Only prepares unsigned proposals and reconciles confirmed effects.
import {isDeepStrictEqual} from 'node:util';
import {atomic,verifyConsent} from './referral-service.mjs';
import {recordVerifiedReceipt} from './pool-record.mjs';
import {receiptQuery,inspectDistribution,distribution} from './pool-sale.mjs';
const check=x=>{if(!x)throw Error('Hold for treasury review')};
import {reviewedPayment} from './treasury-authorization.mjs';
export function paymentReservation(reviewer){
 return async function reserve(pool,digest,bytes,policy){
  return atomic(pool,async db=>{
   const payment=await reviewedPayment(db,digest,bytes,policy,reviewer);
   const result=await db.query(`UPDATE nftree_distribution_queue SET proposed_payment=$2
    WHERE digest=$1 AND prepared_at IS NOT NULL AND proposed_payment IS NULL
    AND EXISTS(SELECT 1 FROM nftree_pool_receipts WHERE digest=$1 AND payment_digest IS NULL)`,[digest,payment]);
   check(result.rowCount===1);
   return payment;
  });
 };
}
export const rememberPayment=paymentReservation();
export async function advance({pool,read,witness,client,firstCheckpoint},digest){
 check(read!==witness&&Number.isSafeInteger(firstCheckpoint)&&firstCheckpoint>0);
 return atomic(pool,async db=>{
  const {rows:[job]}=await db.query(`SELECT q.*,r.proof,r.expires_at FROM nftree_distribution_queue q
   JOIN nftree_pool_reviews r USING(digest) WHERE q.digest=$1 FOR UPDATE OF q SKIP LOCKED`,[digest]);
  if(!job)return {state:'unavailable'};
  if(!job.proof)return {state:'awaiting-consent'};
  const {sale,receipt,recipient}=await recordVerifiedReceipt({db,read,witness,client},digest,
   Math.max(firstCheckpoint,Number(job.checkpoint)+1),(_,c,r,proof)=>verifyConsent(r,proof,c));
  if(receipt.payment_digest)return {state:'settled',payment:receipt.payment_digest};
  const payment=job.proposed_payment;
  if(!payment){
   if(job.prepared_at)return {state:'awaiting-treasury-review',digest};
   await db.query('UPDATE nftree_distribution_queue SET prepared_at=clock_timestamp() WHERE digest=$1',[digest]);
   return {state:'review-required',digest,plan:distribution(sale,recipient)};
  }
  const [a,b]=await Promise.all([read,witness].map(async provider=>{
   const response=await provider(receiptQuery,{digest:payment});
   check(!response.errors?.length);
   return inspectDistribution(response.data,payment,sale,recipient);
  }));
  check(isDeepStrictEqual(a,b));
 // Pending receipts never contribute to verified earnings.
 const updated=await db.query(`UPDATE nftree_pool_receipts SET payment_digest=$2,settled_at=$3
   WHERE digest=$1 AND payment_digest IS NULL AND sale=$4::jsonb`,
   [digest,payment,a.time,JSON.stringify(sale)]);
 check(updated.rowCount===1);
 await recordSale(db,{channel:'original-pool',digest,payment,buyer:sale.buyer,recipient,
   price:poolPrice,time:a.time});
 return {state:'settled',digest:payment};
 });
}

// Scheduled by an approved private runner only. Rotate the cursor between batches.
// Failures do not retrigger a transfer. A later pass only rechecks evidence.
export async function sweep(ctx,after=''){
 const {rows}=await ctx.pool.query(`SELECT q.digest FROM nftree_distribution_queue q
  JOIN nftree_pool_reviews r USING(digest) LEFT JOIN nftree_pool_receipts p USING(digest)
  WHERE q.digest>$1 AND r.proof IS NOT NULL AND p.payment_digest IS NULL
  AND (q.prepared_at IS NULL OR q.proposed_payment IS NOT NULL)
  ORDER BY q.digest LIMIT 10`,[after]);
 const results=[];
 for(const {digest} of rows){
  try{results.push({digest,...await advance(ctx,digest)})}
  catch{results.push({digest,state:'hold'})}
 }
 return {results,next:rows.length===10?rows.at(-1).digest:''};
}
