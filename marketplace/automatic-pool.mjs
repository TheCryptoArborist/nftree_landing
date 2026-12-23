// Private preparation only. No public route, transfer, signature or payment API.
// The caller authenticates the buyer and supplies a trusted draft, never a
// client-selected payee. Store the resulting terms before presenting the draft.
import {chain,decodePurchase,distribution,witnessedSale} from './pool-sale.mjs';
import {poolPrice} from '../public/marketplace/allocation.js';
import {resolveBuyer} from './shop-policy.mjs';

function check(ok){if(!ok)throw Error('Hold sales pool referral for review')}

export async function preparePool({db,client,snapshot,authenticate,saveOnce},bytes,invite){
 const session=await authenticate();
 const tx=decodePurchase(bytes);
 check(session?.network==='sui:mainnet' && session.buyer===tx.buyer && session.expires>Date.now());
 // Pool purchases remain independent of the marketplace sales switch.
 const first=await snapshot(tx.buyer);
 const resolve=async (buyer,state,link)=>{
   check(state.chain===chain && state.buyer===buyer && state.checkpoint===first.checkpoint &&
     Number.isSafeInteger(state.checkpoint) && state.checkpoint>0 &&
     Number.isSafeInteger(state.time) && Math.abs(Date.now()-state.time)<15000);
   return resolveBuyer(db,client,state,buyer,link);
 };
 const {root,recipient}=await resolve(tx.buyer,first,invite);
 if(root!==tx.buyer){
   const linked=await resolve(root,await snapshot(root,first.checkpoint),null);
   check(linked.root===root && linked.recipient===recipient);
 }
 const plan=distribution(tx,recipient);
 const issued=Date.now();
 check(session.expires>issued);
 const terms=Object.freeze({...tx,root,recipient,price:poolPrice,checkpoint:first.checkpoint,
   issued,expires:issued+90000,channel:'original-pool'});
 // Atomic insert by digest. Reject any attempt to rebind or extend a draft.
 check(await saveOnce(terms)===true);
 return {terms,plan};
}

// Use independently verified, finalized transaction data. The store must atomically
// enforce uniqueness of payment coin, NFT and digest across legacy and new paths.
// A receipt is a settlement obligation only. It cannot initiate a treasury payment.
export async function reconcilePoolReferral({load,read,witness,recordOnce},digest){
 const order=await load(digest);
 check(order?.channel==='original-pool' && order.digest===digest && order.price===poolPrice);
 const sale=await witnessedSale(read,witness,digest);
 const time=Date.parse(sale.time);
 check(sale.buyer===order.buyer && sale.pool===order.pool && sale.sequence>order.checkpoint &&
   time>order.issued && time<=order.expires && order.expires-order.issued===90000);
 const plan=distribution(sale,order.recipient);
 return recordOnce({sale,order,plan,status:'pending-treasury-settlement'});
}
