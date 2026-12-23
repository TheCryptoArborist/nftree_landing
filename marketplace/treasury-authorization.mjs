// Approving a plan is a personal message. It cannot spend SUI.
import {randomBytes,createHash} from 'node:crypto';
import {isValidPersonalMessageSignature} from '@mysten/sui/verify';
import {destinations} from '../public/marketplace/allocation.js';
import {distribution,unsignedDistribution} from './pool-sale.mjs';
const authority=destinations[1]; // 6C08 holds the original sales proceeds.
const check=x=>{if(!x)throw Error('Hold for fund review')};
const hash=kind=>createHash('sha256').update(kind).digest('hex');
async function describe(db,digest){
 const {rows:[r]}=await db.query(`SELECT p.sale,r.recipient FROM nftree_distribution_queue q
  JOIN nftree_pool_receipts p USING(digest) JOIN nftree_pool_reviews r USING(digest)
  WHERE q.digest=$1 AND q.prepared_at IS NOT NULL AND q.proposed_payment IS NULL
  AND p.payment_digest IS NULL AND r.proof IS NOT NULL FOR UPDATE OF q`,[digest]);
 check(r&&r.sale.digest===digest);
 const plan=distribution(r.sale,r.recipient);
 const kind=await unsignedDistribution(r.sale,r.recipient).build({onlyTransactionKind:true});
 return {plan,kind,coin:r.sale.coin};
}
function review(digest,{plan,kind,coin},nonce,expires){
 const amount=x=>BigInt(x)/1000000000n+'.'+String(BigInt(x)%1000000000n).padStart(9,'0')+' SUI';
 return ['NFTree.net | Sui mainnet | Original pool settlement',
  'Review only. No transfer or gas authorization.','Sale '+digest,
  'Proceeds '+coin.objectId+' version '+coin.version,
  'Retain '+amount(plan.reserve.amount)+' in '+authority,
  ...plan.payments.map(p=>'Pay '+amount(p.amount)+' to '+p.address),
  'Transaction kind SHA-256 '+hash(kind),'Nonce '+nonce,'Expires '+expires.toISOString()].join('\n');
}
export const treasuryReview=createTreasuryReview(authority);
export function createTreasuryReview(reviewer){
 return async function reviewPlan(db,user,body,client){
 check(user.buyer===reviewer&&typeof body.digest==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(body.digest));
 const {digest,action,proof}=body;
 const data=await describe(db,digest);
 if(action==='review'){
  check(Object.keys(body).length===2);
  const expires=new Date(Math.min(user.expires,Date.now()+90000));
  const nonce=randomBytes(32).toString('hex');
  const message=review(digest,data,nonce,expires);
  const result=await db.query(`INSERT INTO nftree_treasury_approvals AS a(digest,authority,nonce,message,expires)
   VALUES($1,$2,$3,$4,$5) ON CONFLICT(digest) DO UPDATE SET nonce=excluded.nonce,
   message=excluded.message,expires=excluded.expires
   WHERE a.proof IS NULL AND a.expires<=clock_timestamp()`,[digest,reviewer,nonce,message,expires]);
  check(result.rowCount===1);
  return {message,expires};
 }
 check(action==='approve'&&Object.keys(body).length===3&&typeof proof==='string'&&proof.length<=8192);
 const {rows:[r]}=await db.query(`SELECT * FROM nftree_treasury_approvals
  WHERE digest=$1 AND authority=$2 AND proof IS NULL AND expires>clock_timestamp() FOR UPDATE`,[digest,reviewer]);
 check(r&&review(digest,data,r.nonce,r.expires)===r.message);
 check(await isValidPersonalMessageSignature(new TextEncoder().encode(r.message),proof,{address:reviewer,client}));
 const accepted=await db.query(`UPDATE nftree_treasury_approvals SET proof=$2,approved_at=clock_timestamp()
  WHERE digest=$1 AND proof IS NULL AND expires>clock_timestamp()`,[digest,proof]);
 check(accepted.rowCount===1&&user.expires>Date.now());
 return {state:'approved-review-only',digest,expires:r.expires,kindHash:hash(data.kind)};
}
}

// Private reservation only. No signing, submission or network transaction API.
// Gas ceilings and current epoch come from trusted operator configuration.
export async function reviewedPayment(db,digest,bytes,policy,reviewer=authority){
 const {Transaction,TransactionDataBuilder}=await import('@mysten/sui/transactions');
 const {chain}=await import('./pool-sale.mjs');
 const {maxGasMist,epoch,client}=policy;
 check(typeof maxGasMist==='bigint'&&maxGasMist>0n&&typeof epoch==='bigint'&&epoch>=0n);
 check(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=16384);
 const raw=bytes.slice();
 const tx=Transaction.from(raw).getData();
 const expiry=tx.expiration?.ValidDuring;
 check(tx.sender===authority&&tx.gasData.owner===authority&&tx.gasData.payment?.length===0&&
   BigInt(tx.gasData.price)>0n&&BigInt(tx.gasData.budget)>0n&&BigInt(tx.gasData.budget)<=maxGasMist&&
   expiry?.chain===chain&&expiry.minEpoch!=null&&expiry.maxEpoch!=null&&
   BigInt(expiry.minEpoch)===epoch&&BigInt(expiry.maxEpoch)===epoch+1n);
 const data=await describe(db,digest);
 const kind=TransactionDataBuilder.restore(tx).build({onlyTransactionKind:true});
 check(hash(kind)===hash(data.kind));
 const {rows:[a]}=await db.query(`SELECT * FROM nftree_treasury_approvals
  WHERE digest=$1 AND authority=$2 AND proof IS NOT NULL AND expires>clock_timestamp()`,[digest,reviewer]);
 check(a&&a.message===review(digest,data,a.nonce,a.expires));
 check(await isValidPersonalMessageSignature(new TextEncoder().encode(a.message),a.proof,{address:reviewer,client}));
 return TransactionDataBuilder.getDigestFromBytes(raw);
}
