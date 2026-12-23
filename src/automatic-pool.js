// Staged, read-only review. Nothing in this adapter requests a wallet signature.
import {validCode,validWallet} from '../public/marketplace/protocol.js';
import {poolPrice,allocation} from '../public/marketplace/allocation.js';
export async function poolReview(current,prepare) {
 const before=current();
 const {buyer,network,source,shopping}=before;
 if(!validWallet(buyer)||shopping.wallet!==buyer||network!=='sui:mainnet'||source!=='original-pool')
   throw Error('Original pool only');
 const invite=shopping.state==='none'||shopping.state==='self'?null:shopping.code;
 if(!['none','saved','self'].includes(shopping.state)||
    (shopping.state==='saved'&&!validCode(invite)))throw Error('Check invitation');
 const order=await prepare({invite});
 const after=current();
 if(after.buyer!==buyer||after.network!==network||after.source!==source||after.shopping!==shopping||
    order.channel!==source||order.buyer!==buyer||order.price!==poolPrice||
    !Number.isSafeInteger(order.expires)||order.expires<=Date.now()||order.expires>Date.now()+90000||
    (order.recipient!==null&&(!validWallet(order.recipient)||order.recipient===buyer)))
   throw Error('Refresh purchase review');
 const split=allocation(order.price,order.recipient!==null);
 const el=id=>document.getElementById(id);
 el('poolBuyer').textContent=buyer;
 el('poolTotal').textContent='25 SUI';
 el('poolNotice').textContent=order.recipient?
   '4% referral · 1 SUI included in the price. Treasury settlement follows verified delivery.':
   'Direct purchase · No referral commission.';
 el('poolAddress').textContent=order.recipient||'';
 el('poolStatus').textContent='Simulation only. No payment or transfer.';
 el('poolCheck').hidden=el('poolManage').hidden=true;
 el('poolContinue').disabled=true;
 el('poolContinue').textContent='Payments disabled';
 el('poolClose').onclick=()=>el('poolReview').close();
 el('poolReview').showModal();
 return split;
}
