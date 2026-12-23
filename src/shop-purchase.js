// Draft only. No executable release pins, wallet access, signing or submission.
import {previewPolicy} from '../public/marketplace/preview-release.js';
import {Transaction} from '@mysten/sui/transactions';
import {reviewQuote} from '../marketplace/shop-terms.mjs';
import {validWallet} from '../public/marketplace/protocol.js';
const collection='0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
const release=null;
export async function preparePurchase(buyer,terms,signature){
 return buildDraft(release,buyer,terms,signature);
}
// Pins must come from reviewed release code, never from a remote order.
export async function buildDraft(pins,buyer,terms,signature){
 if(!pins||!validWallet(pins.packageId)||!pins.listingVersion||!pins.marketVersion||
   !validWallet(buyer)||pins.generation!==terms.generation)throw Error('Checkout disabled');
 previewPolicy(pins);
 const order=Object.freeze({...terms});
 const sig=Uint8Array.from(signature);
 const split=await reviewQuote(order,sig,pins.publicKey,buyer);
 const tx=new Transaction();
 tx.setSender(buyer);
 const [payment]=tx.splitCoins(tx.gas,[tx.pure.u64(order.price)]);
 const shared=(objectId,initialSharedVersion,mutable=true)=>tx.sharedObjectRef({objectId,initialSharedVersion,mutable});
 tx.moveCall({target:pins.packageId+'::dual::purchase',typeArguments:[collection],arguments:[
   shared(order.market,pins.marketVersion),shared(order.listing,pins.listingVersion),payment,
   tx.pure.address(order.root),tx.pure.option('address',order.recipient),tx.pure.u64(order.expires),
   tx.pure.vector('u8',sig),shared('0x6',1,false)
 ]});
 return {tx,order,split};
}
