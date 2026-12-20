// Private batch only. No public handler or active schedule. The server adapter
// passes the real recordPoolSale function, never an HTTP request or buyer input.
const slotMs=300000;
const delays=[0,1,3,12,72,288]; // Five-minute slots after consent expiry.
const limit=6;
export function recoverySlot(expires,now){
 const elapsed=Math.floor(now/slotMs)-Math.ceil(expires/slotMs);
 return delays.includes(elapsed)?elapsed:null;
}

// Database time determines the retry slot. It never replaces the on-chain
// purchase timestamp or the signed deadline checked by recordPoolSale.
const candidates=`
WITH tick AS (SELECT date_bin(interval '5 minutes',statement_timestamp(),
 '2000-01-01 00:00:00+00'::timestamptz) AS at_time)
SELECT r.digest,r.expires_at,r.accepted_at,t.at_time
FROM tick t CROSS JOIN unnest($1::integer[]) AS d(slots)
CROSS JOIN public.nftree_pool_reviews r
WHERE r.expires_at > t.at_time - (d.slots+1)*interval '5 minutes'
AND r.expires_at <= t.at_time - d.slots*interval '5 minutes'
AND r.network='sui:mainnet' AND r.proof IS NOT NULL AND r.accepted_at IS NOT NULL
AND NOT EXISTS (SELECT 1 FROM public.nftree_pool_receipts p WHERE p.digest=r.digest)
ORDER BY md5(r.digest || ':' || d.slots::text),r.digest LIMIT $2`;
export async function recoverBatch(ctx,recordPoolSale){
 const ready=ctx?.validator===undefined
  ? typeof ctx?.read==='function'&&typeof ctx.witness==='function'&&ctx.read!==ctx.witness
  : typeof ctx.validator?.sale==='function'&&!ctx.read&&!ctx.witness;
 if(!ready||!ctx.client||typeof recordPoolSale!=='function')
  throw Error('Recovery readers unavailable');
 const {rows}=await ctx.db.query(candidates,[delays,limit+1]);
 const totals={created:0,existing:0,unresolved:0,lastAttempt:0,overflow:rows.length>limit};
 const seen=new Set();
 for(const row of rows.slice(0,limit)){
  const {digest,expires_at,accepted_at,at_time}=row;
  const slot=recoverySlot(+expires_at,+at_time);
  if(!accepted_at||!(+accepted_at<+expires_at)||slot===null||
    !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(digest)||seen.has(digest))continue;
  seen.add(digest);
  try{
   const result=await recordPoolSale(ctx,digest);
   if(result.sale.digest!==digest||typeof result.created!=='boolean')throw Error('Incomplete receipt');
   totals[result.created?'created':'existing']++;
  }catch{
   // No raw provider errors, signatures or addresses in job output.
   totals.unresolved++;
   if(slot===delays.at(-1))totals.lastAttempt++;
  }
 }
 return totals;
}
