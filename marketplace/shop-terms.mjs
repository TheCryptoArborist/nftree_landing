// Server-only policy. Inputs come from validated records at a common checkpoint.
// No route or live signing service is installed by this module.
import {bcs} from '@mysten/sui/bcs';
import {Ed25519PublicKey} from '@mysten/sui/keypairs/ed25519';
import {validWallet,validCode,suiLinkSeed} from '../public/marketplace/protocol.js';
import {allocation} from '../public/marketplace/allocation.js';
import {market,listing,id} from '../public/marketplace/paused-listing.js';
const guard=ok=>{if(!ok)throw Error('Refresh checkout')};
const address=x=>validWallet(x)&&BigInt(x)!==0n;
const domain='nftree.net/sui:mainnet/checkout/v1';
const schema=bcs.struct('CheckoutTerms',{
 domain:bcs.string(),market:bcs.Address,listing:bcs.Address,original:bcs.Address,
 generation:bcs.u64(),revision:bcs.u64(),price:bcs.u64(),buyer:bcs.Address,
 root:bcs.Address,recipient:bcs.option(bcs.Address),expires:bcs.u64()
});
function binding(row,buyer){
 guard(row.buyer===buyer && address(row.root) && address(row.recipient) &&
   row.recipient!==buyer && row.recipient!==row.root);
 return {root:row.root,recipient:row.recipient};
}
// null means verified absence. Undefined, partial or contradictory reads block checkout.
export async function attribution(buyer,invite,{legacy,member,pending},resolve){
 guard(address(buyer)&&pending===null&&legacy!==undefined&&member!==undefined);
 const permanent=[member,legacy].filter(x=>x!==null).map(x=>binding(x,buyer));
 if(permanent.length){
   const first=permanent[0];
   guard(permanent.every(x=>x.root===first.root&&x.recipient===first.recipient));
   return first;
 }
 if(invite===null)return {root:buyer,recipient:null};
 guard(validCode(invite));
 const recipient=await resolve(invite);
 guard(address(recipient));
 const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(suiLinkSeed(recipient)));
 guard(Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join('')===invite);
 return {root:buyer,recipient:buyer===recipient?null:recipient};
}
export function checkoutTerms(view,buyer,choice){
 guard(view.market===market&&view.listing===listing&&view.original===id&&view.price==='25000000000'&&
   view.revision==='1'&&view.consents===15&&view.paused===false&&address(buyer)&&
   /^[1-9][0-9]*$/.test(view.generation)&&Number.isSafeInteger(view.time)&&
   Math.abs(Date.now()-view.time)<15000);
 if(choice.recipient===null)guard(choice.root===buyer);
 else binding({...choice,buyer},buyer);
 return Object.freeze({domain,market,listing,original:id,generation:view.generation,revision:view.revision,
  price:view.price,buyer,root:choice.root,recipient:choice.recipient,expires:view.time+90000});
}
export function encodeTerms(terms){return schema.serialize(terms).toBytes()}
export async function reviewQuote(terms,signature,publicKey,buyer){
 guard(address(buyer)&&typeof terms.generation==="string"&&/^[1-9][0-9]*$/.test(terms.generation)&&Number.isSafeInteger(terms.expires));
 if(terms.recipient===null)guard(terms.root===buyer);
 else binding(terms,buyer);
 guard(terms.buyer===buyer&&terms.domain===domain&&terms.market===market&&terms.listing===listing&&
   terms.original===id&&terms.price==='25000000000'&&terms.revision==='1'&&
   terms.expires>Date.now()&&terms.expires<=Date.now()+120000);
 guard(await new Ed25519PublicKey(publicKey).verify(encodeTerms(terms),signature));
 return allocation(terms.price,terms.recipient!==null);
}
