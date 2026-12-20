import {distribution} from './pool-sale.mjs';
import {projectAdmin, destinations} from '../public/marketplace/payout-proof.js';

export const canReadLedger=wallet=>wallet===projectAdmin || wallet===destinations[1];

// Called after consuming a fresh signed read challenge. No ledger creation,
// transaction construction, signing, or settlement on this route.
export async function ledgerSnapshot(db,wallet){
 if(!canReadLedger(wallet)) throw Error('Unauthorized ledger access');
 const {rows:[tables]}=await db.query(`SELECT to_regclass('public.nftree_pool_receipts') AS receipts,
 to_regclass('public.nftree_pool_reviews') AS reviews`);
 const base={network:'sui:mainnet',wallet,payments:false,asOf:new Date().toISOString()};
 if(!tables.receipts&&!tables.reviews)return {...base,available:false};
 if(!tables.receipts||!tables.reviews)throw Error('Incomplete ledger');
 const {rows}=await db.query(`SELECT p.digest,p.item,p.coin,p.sale,p.payment_digest,p.settled_at,
 r.pool_id,r.buyer,r.recipient,r.code,r.accepted_at,r.expires_at,c.transaction_id,c.recipient AS credited,c.code AS credited_code,
 c.amount_atomic::text AS amount,c.asset,c.decimals
 FROM nftree_pool_receipts p JOIN nftree_pool_reviews r USING(digest)
 LEFT JOIN nftree_referral_commissions c ON c.network='sui:mainnet'
 AND c.transaction_id=p.digest AND c.event_index=0
 ORDER BY p.sale->>'time' DESC,p.digest LIMIT 5001`);
 if(rows.length>5000)throw Error('Ledger exceeds review limit');
 const records=rows.map(r=>{
  const s=r.sale;
  if(!s||s.pool!==r.pool_id||s.digest!==r.digest||s.buyer!==r.buyer||s.item!==r.item||
   s.coin?.objectId!==r.coin||!Number.isFinite(Date.parse(s.time)))throw Error('Inconsistent receipt');
  const paid=!!r.payment_digest&&!!r.settled_at;
  const matched=r.recipient&&paid ? r.transaction_id===r.digest&&r.credited===r.recipient&&
    r.credited_code===r.code&&r.amount==='1000000000'&&r.asset==='0x2::sui::SUI'&&r.decimals===9 : !r.transaction_id;
  const status=!matched||!!r.payment_digest!==!!r.settled_at?'hold':paid?'paid':'pending';
  const issue=status!=='hold'?null:
   !!r.payment_digest!==!!r.settled_at?'Settlement date or digest missing':
   !paid?'Commission recorded before settlement':
   !r.recipient?'Commission on a direct sale':
   !r.transaction_id?'Commission missing after settlement':
   r.credited!==r.recipient||r.credited_code!==r.code?'Commission recipient or referral code differs':
   'Commission amount or asset differs';
  return {...(issue?{issue,accepted:r.accepted_at,expires:r.expires_at}:{}),digest:r.digest,item:r.item,coin:r.coin,serial:String(s.serial),pool:s.pool,
   time:s.time,buyer:s.buyer,recipient:r.recipient,status,payment:r.payment_digest,settled:r.settled_at,
   ...distribution(s,r.recipient)};
 });
 return {...base,available:true,records};
}

// Private admin report only, in the same read-only snapshot as the receipts.
// A signed review may have been abandoned before a transaction was submitted.
export async function unresolvedReviews(db,wallet){
 if(!canReadLedger(wallet))throw Error('Unauthorized review access');
 const {rows}=await db.query(`SELECT r.digest,r.buyer,r.pool_id,r.recipient,r.accepted_at,r.expires_at
 FROM public.nftree_pool_reviews r
 WHERE r.network='sui:mainnet' AND r.proof IS NOT NULL AND r.accepted_at IS NOT NULL
 AND r.recipient IS NOT NULL AND r.expires_at<=transaction_timestamp()
 AND NOT EXISTS (SELECT 1 FROM public.nftree_pool_receipts p WHERE p.digest=r.digest)
 ORDER BY r.expires_at,r.digest LIMIT 5001`);
 if(rows.length>5000)throw Error('Review limit exceeded');
 return rows.map(r=>({digest:r.digest,buyer:r.buyer,pool:r.pool_id,recipient:r.recipient,
  accepted:r.accepted_at,expires:r.expires_at}));
}
