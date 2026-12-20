// For an authenticated, reviewed checkout adapter only. No deployment flag.
import {Transaction} from '@mysten/sui/transactions';
import {toBase64} from '@mysten/sui/utils';
import {decodePurchase,distribution} from '../marketplace/pool-sale.mjs';
import {poolConsent} from '../marketplace/pool-consent.mjs';

export async function reviewPoolPurchase({transaction,account,wallet,client,service,expectedRecipient,current=()=>true}){
 const bytes=toBase64(await transaction.build({client}));
 const {buyer,pool,digest}=decodePurchase(bytes);
 const same=()=>current()&&account.address===buyer&&wallet.accounts.some(a=>a.address===buyer&&a.chains.includes('sui:mainnet'));
 if(!same()||!wallet.features['sui:signTransaction']||!wallet.features['sui:signPersonalMessage'])
  throw Error('Select the original buyer account and a compatible wallet.');
 const r=await service.prepare({bytes,wallet:buyer});
 distribution({buyer},r.recipient);
 const remaining=()=>Date.parse(r.expires)-Date.now();
 if(!same()||r.digest!==digest||r.recipient!==expectedRecipient||!/^[a-f0-9]{64}$/.test(r.nonce)||
   !(remaining()>0&&remaining()<=120000))throw Error('Referral details changed. Review again.');
 const text=poolConsent({buyer,pool_id:pool,digest,recipient:r.recipient,nonce:r.nonce,expires_at:r.expires});
 if(r.message!==text)throw Error('Invalid purchase terms.');
 const {signature}=await wallet.features['sui:signPersonalMessage'].signPersonalMessage({
  account,message:new TextEncoder().encode(text)});
 if(!same()||!signature||remaining()<=0)throw Error('Review expired or cancelled.');
 const saved=await service.accept({wallet:buyer,digest,proof:signature});
 if(!same()||saved.digest!==digest||remaining()<=0)throw Error('Purchase review unavailable.');
 // No transaction execution here. The caller must persist the digest before
 // submitting and reconcile uncertain results rather than silently retrying.
 const signed=await wallet.features['sui:signTransaction'].signTransaction({
  transaction:Transaction.from(bytes),account,chain:'sui:mainnet'});
 if(!same()||signed.bytes!==bytes||!signed.signature||remaining()<=0)
  throw Error('Transaction changed or expired. Nothing submitted.');
 return {digest,bytes:signed.bytes,signature:signed.signature};
}

import {fromBase64} from '@mysten/sui/utils';
import {capture,rememberSale,forgetSale,checkReceipt,pendingSale,trackPoolSales} from '../public/marketplace/pool-capture.js';

export async function trackedPurchase({transaction,account,wallet,client,review}){
 const buyer=account.address;
 if(!trackPoolSales||!review.current()||review.buyer!==buyer||pendingSale(buyer))throw Error('Check your pool review first.');
 let terms;
 const service={
  async prepare({bytes}){
   const {digest,pool}=decodePurchase(bytes);
   if(pool!==review.pool||!review.current())throw Error('Pool changed. Review again.');
   const nonce=Array.from(crypto.getRandomValues(new Uint8Array(32)),n=>n.toString(16).padStart(2,'0')).join('');
   const expires=new Date(Date.now()+110000).toISOString();
   terms={bytes,digest,nonce,expires};
   const recipient=review.recipient;
   return {digest,nonce,expires,recipient,message:poolConsent({buyer,pool_id:pool,digest,recipient,nonce,expires_at:expires})};
  },
  accept({proof}){return capture('poolConsent',buyer,{...terms,proof})}
 };
 const signed=await reviewPoolPurchase({transaction,account,wallet,client,service,expectedRecipient:review.recipient,current:review.current});
 const {digest}=signed;
 if(!review.current()||Date.parse(terms.expires)-Date.now()<15000)throw Error('Review expired. Nothing submitted.');
 rememberSale(buyer,digest);
 let result;
 try{
  result=await client.executeTransaction({transaction:fromBase64(signed.bytes),signatures:[signed.signature]});
 }catch{/* Response lost. Never submit a second transaction. */}
 if(result?.FailedTransaction?.digest===digest){
  forgetSale(buyer,digest);
  throw Error('The network rejected the purchase. No commission was recorded.');
 }
 for(const delay of [0,1500,4000]){
  if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
  try{
   await checkReceipt(buyer,digest);
   return {digest,tracked:true};
  }catch{/* Retry only the receipt lookup. */}
 }
 throw Error('Purchase confirmation pending. Do not buy again. Reopen the mint review to check '+digest);
}
