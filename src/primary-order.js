// Shared canonical Move encoding. Never deserialize commands from an HTTP response.
import { bcs } from '@mysten/sui/bcs';
import { Ed25519PublicKey } from '@mysten/sui/keypairs/ed25519';
import { Transaction } from '@mysten/sui/transactions';
import { payouts } from '../public/marketplace/allocation.js';
import { validWallet, validCode } from '../public/marketplace/protocol.js';

const NFTREE_TYPE = '0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';

const Order = bcs.struct('Order',{
  domain:bcs.vector(bcs.u8()),market:bcs.Address,listing:bcs.Address,item:bcs.Address,
  buyer:bcs.Address,price:bcs.u64(),fixed:bcs.bool(),revision:bcs.u64(),generation:bcs.u64(),issued:bcs.u64(),referrer:bcs.option(bcs.Address),
  expires:bcs.u64(),nonce:bcs.Address,
});

export function orderBytes(order) {
  return Order.serialize({...order,domain:Array.from(new TextEncoder().encode('nftree.net/sui:mainnet/primary/v2')),
    item:order.id,referrer:order.recipient,nonce:'0x'+order.nonce}).toBytes();
}

const bytes = hex => Uint8Array.from(hex.match(/../g),pair=>parseInt(pair,16));
const sig = hex => typeof hex==='string' && /^[0-9a-f]{128}$/.test(hex);

// Pins must ship in the reviewed wallet bundle. Never accept pins from the order API.
const walletPins = null;
export const canReviewOrder = () => walletPins !== null;
export async function preparePrimaryOrder(buyer,quote,envelope) {
  return checkedDraft(walletPins,buyer,quote,envelope);
}

export async function checkedDraft(approved,buyer,quote,envelope) {
  if (!approved || !validWallet(approved.packageId) || !validWallet(buyer) ||
      quote.buyer!==buyer || quote.market!==approved.marketId || quote.generation!==approved.generation ||
      !validCode(approved.publicKey) || !validCode(approved.verifier) || approved.publicKey===approved.verifier ||
      !validCode(quote.nonce) || quote.nonce!==envelope.nonce || quote.recipient===buyer ||
      !sig(envelope.signature) || !sig(envelope.counterSignature) ||
      !Number.isSafeInteger(envelope.issued) || !Number.isSafeInteger(quote.expires) ||
      envelope.issued>Date.now() || quote.expires<=Date.now() || quote.expires-envelope.issued>120000 ||
      !approved.listings.some(x=>x.item===quote.id && x.listing===quote.listing && x.fixed===quote.fixed))
    throw Error('Authorization unavailable');
  const legs=payouts(quote.price,quote.recipient);
  if (legs.length!==quote.legs.length || legs.some(({address,amount,leg},i)=>
      quote.legs[i].leg!==leg || quote.legs[i].amount!==amount || quote.legs[i].address!==address))
    throw Error('Payout mismatch');
  const order={...quote,issued:envelope.issued};
  const payload=orderBytes(order);
  const signature=bytes(envelope.signature),counterSignature=bytes(envelope.counterSignature);
  if (!await new Ed25519PublicKey(bytes(approved.publicKey)).verify(payload,signature) ||
      !await new Ed25519PublicKey(bytes(approved.verifier)).verify(payload,counterSignature) ||
      Date.now()>=order.expires) throw Error('Unauthorized order');
  const tx = new Transaction();
  tx.setSender(order.buyer);
  const [payment] = tx.splitCoins(tx.gas,[tx.pure.u64(order.price)]);
  tx.moveCall({
    target:approved.packageId+'::primary::buy',typeArguments:[NFTREE_TYPE],
    arguments:[tx.object(order.market),tx.object(order.listing),tx.pure.u64(order.revision),
      payment,tx.pure.option('address',order.recipient),tx.pure.u64(order.issued),tx.pure.u64(order.expires),
      tx.pure.address('0x'+order.nonce),tx.pure.vector('u8',Array.from(signature)),tx.pure.vector('u8',Array.from(counterSignature)),tx.object.clock()],
  });
  return tx.getData();
}

