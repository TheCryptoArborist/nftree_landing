// For an authenticated, reviewed checkout adapter only. No deployment flag.
import {Transaction} from '@mysten/sui/transactions';
import {toBase64} from '@mysten/sui/utils';
import {decodePurchase,distribution} from '../marketplace/pool-sale.mjs';
import {poolConsent} from '../marketplace/pool-consent.mjs';

export async function reviewPoolPurchase({transaction,account,wallet,client,service,expectedRecipient}){
 const bytes=toBase64(await transaction.build({client}));
 const {buyer,pool,digest}=decodePurchase(bytes);
 const same=()=>account.address===buyer&&wallet.accounts.some(a=>a.address===buyer&&a.chains.includes('sui:mainnet'));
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
