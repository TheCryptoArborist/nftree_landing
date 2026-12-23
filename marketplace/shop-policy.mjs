// Private adapter. No public endpoint. The caller must supply a trusted,
// current chain reader and a read-only repeatable-read database connection.
import {verifiedMember} from './dual-binding.mjs';
import {attribution,checkoutTerms} from './shop-terms.mjs';
import {validWallet} from '../public/marketplace/protocol.js';
export async function prepareTerms(db,client,chain,buyer,invite){
 const state=await chain(buyer);
 const choice=await resolveBuyer(db,client,state,buyer,invite);
 return checkoutTerms(state.view,buyer,choice);
}
export async function resolveBuyer(db,client,{member,pending},buyer,invite){
 if(!validWallet(buyer))throw Error('Invalid wallet');
 const {rows}=await db.query("SELECT permanent FROM nftree_effective_bindings WHERE network='sui:mainnet' AND buyer=$1",[buyer]);
 if(rows.length>1||rows.length===1&&rows[0].permanent!==true)throw Error('Hold for review');
 const legacy=rows.length===0?null:await verifiedMember(db,client,buyer);
 // Confirmed referred pool deliveries survive a change of browser. An
 // unresolved receipt or a conflicting permanent recipient requires review.
 const prior=await db.query(`SELECT DISTINCT r.recipient, p.payment_digest IS NULL AS unresolved
 FROM public.nftree_pool_reviews r JOIN public.nftree_pool_receipts p USING(digest)
 WHERE r.network='sui:mainnet' AND r.buyer=$1 AND r.proof IS NOT NULL
 AND r.recipient IS NOT NULL LIMIT 2`,[buyer]);
 if(prior.rows.length>1||prior.rows[0]?.unresolved)throw Error('Hold pool referral');
 if(prior.rows.length){
   const {recipient}=prior.rows[0];
   if([legacy,member].some(v=>v&&v.recipient!==recipient))throw Error('Conflicting referral');
   if(!legacy&&member===null)member={buyer,root:buyer,recipient};
 }
 const choice=await attribution(buyer,invite,{legacy,member,pending},async code=>{
   const found=await db.query(`SELECT w.address FROM nftree_referral_wallets w
     JOIN nftree_affiliates a ON a.code=w.code AND w.address=a.wallet
     WHERE w.network='sui:mainnet' AND w.code=$1`,[code]);
   if(found.rows.length!==1)throw Error('Invalid invitation');
   return found.rows[0].address;
 });
 if(choice.recipient!==null){
   const result=await db.query(`SELECT w.address FROM nftree_referral_wallets w
     JOIN nftree_affiliates a ON a.code=w.code AND w.address=a.wallet
     WHERE w.network='sui:mainnet' AND w.address=$1`,[choice.recipient]);
   if(result.rows.length!==1 || result.rows[0].address!==choice.recipient)throw Error('Unverified affiliate');
 }
 return choice;
}
