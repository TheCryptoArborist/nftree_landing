// Private checkout integration. Mount only on a reviewed, disabled checkout.
import {slushSession} from './slush-referral-session.js';
import {reviewCheckout,displayQuote} from './automatic-checkout.js';
import {poolReview} from './automatic-pool.js';

export function mountCheckoutLogin({dialog,current,pins,adapter}){
 const initial=current();
 const official=initial.source==='official';
 if(location.origin!=='https://nftree.net'||!dialog.open||
    (official?dialog.id!=='detail'||!dialog.querySelector('#actions button:disabled'):
     initial.source!=='original-pool'||dialog.id!=='poolReview'||!dialog.querySelector('#poolContinue:disabled')))
   throw Error('Checkout unavailable');
 const session=slushSession(current,adapter);
 const box=document.createElement('section'),status=document.createElement('p');
 const button=document.createElement('button');
 const preview=document.createElement('div');
 status.setAttribute('role','status');
 button.type='button';
 button.textContent='Sign in with Slush';
 status.textContent='Verify your wallet for five minutes with a free message. Payments stay disabled.';
 box.append(status,button,preview);
 dialog.querySelector(official?'#actions':'#poolContinue').before(box);
 let closed=false,signed=false,timer;
 const clear=()=>{
  clearTimeout(timer);
  preview.replaceChildren();
  if(!official)for(const id of ['poolAddress','poolBuyer','poolNotice','poolStatus'])
   dialog.querySelector('#'+id).textContent='';
 };
 function close(){
  if(closed)return;
  closed=true;
  clear();
  box.remove();
  window.removeEventListener('nftree:account',change);
  window.removeEventListener('nftree:shopping',close);
  window.removeEventListener('pagehide',close);
  dialog.removeEventListener('close',close);
  session.dispose();
  if(signed||button.disabled)void session.logout().catch(()=>{});
 }
 function change({detail}){
  if(detail?.accountAddress!==initial.buyer||detail?.walletName!==initial.walletName)close();
 }
 window.addEventListener('nftree:account',change);
 window.addEventListener('nftree:shopping',close);
 window.addEventListener('pagehide',close);
 dialog.addEventListener('close',close);
 function check(){
  const now=current();
  if(closed||!dialog.open||now.buyer!==initial.buyer||now.walletName!==initial.walletName||
     now.source!==initial.source||now.revision!==initial.revision||now.invite!==initial.invite||
     now.network!=='sui:mainnet')throw Error('Checkout changed');
 }
 async function end(message){
  clear();
  signed=false;
  session.invalidate();
  button.disabled=true;
  try{await session.logout();status.textContent=message}
  catch{status.textContent='Local session cleared. Server sign-out could not be verified. The session expires within five minutes.'}
  button.textContent='Sign in with Slush';
  button.disabled=false;
 }
 button.onclick=async()=>{
  if(closed||button.disabled)return;
  button.disabled=true;
  if(signed)return end('Signed out.');
  try{
   check();
   status.textContent='Review the sign-in message in Slush.';
   await session.login();
   check();
   signed=true;
   let expiry=session.expiresAt();
   if(official){
    const quote=await reviewCheckout(pins,current,undefined,session);
    check();
    displayQuote(preview,quote);
    expiry=Math.min(expiry,quote.order.expires-5000);
   }else{
    await poolReview(current,async({invite})=>{
     const {terms}=await session.pool(invite);
     check();
     expiry=Math.min(expiry,terms.expires-5000);
     return terms;
    });
   }
   check();
   status.textContent='Wallet verified for this review. Payments disabled.';
   button.textContent='Sign out';
   timer=setTimeout(()=>end('Review expired. Sign in to refresh.'),Math.max(0,expiry-Date.now()));
   button.disabled=false;
  }catch{
   if(!closed)await end('Review unavailable. Check your wallet and try again.');
  }
 };
 return close;
}
