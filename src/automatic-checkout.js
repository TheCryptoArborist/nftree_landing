import {fromHex} from '@mysten/sui/utils';
import {buildDraft} from './shop-purchase.js';
import {validCode} from '../public/marketplace/protocol.js';

// Only return an unsigned transaction kind. The release still has no submission path.
export async function reviewCheckout(pins,current,signal,session){
 const start=current();
 const {buyer,invite,network}=start;
 if(start.source!=='official'||network!=='sui:mainnet'||(invite!==null&&!validCode(invite)))throw Error('Check invitation');
 function fresh(){
  const now=current();
  if(now.source!=='official'||signal?.aborted||now.buyer!==buyer||now.invite!==invite||now.network!==network||
    now.revision!==start.revision)throw Error('Checkout changed');
 }
 const response=session?null:await fetch('/.netlify/functions/nftree-quote',{
  method:'POST',cache:'no-store',credentials:'same-origin',redirect:'error',signal,
  headers:{'Content-Type':'application/json','X-NFTree-Wallet':buyer},body:JSON.stringify({invite})
 });
 if(response&&!response.ok)throw Error('Refresh checkout');
 const {terms,signature}=session?await session.quote(invite):await response.json();
 fresh();
 if(typeof signature!=='string'||!(/^[a-f0-9]{128}$/).test(signature))throw Error('Check quote');
 const {tx,order,split}=await buildDraft(pins,buyer,terms,fromHex(signature));
 const kind=await tx.build({onlyTransactionKind:true});
 function check(){
  fresh();
  if(order.expires<=Date.now()+5000)throw Error('Quote expired');
 }
 check();
 return Object.freeze({order,split:Object.freeze(split),check,kind:()=>{check();return kind.slice()}});
}

export function displayQuote(panel,quote){
 quote.check();
 const {order,split}=quote;
 const text=document.createElement('p');
 text.textContent=order.recipient===null?'Direct purchase · No referral commission.':
  '4% referral · '+String(BigInt(split.referral)/1000000000n)+' SUI included in the price. This referral stays with your wallet after purchase.';
 const wallet=document.createElement('p');
 wallet.style.overflowWrap='anywhere';
 wallet.textContent=order.recipient||'';
 panel.replaceChildren(text,wallet);
}

// Attach to the official item dialog only. The parent supplies trusted release
// configuration and a live account/invite reader. No wallet methods here.
export function attachReview(dialog,pins,current){
 let controller,timer,revision=0;
 const result=dialog.querySelector('#result');
 const terms=dialog.querySelector('#terms');
 const clear=()=>{
  revision++;
  clearTimeout(timer);
  controller?.abort();
  result.replaceChildren();
 };
 async function refresh(){
  clear();
  if(!dialog.open)return;
  const version=revision;
  controller=new AbortController();
  dialog.querySelectorAll('#actions > :not(button:disabled)').forEach(node=>node.remove());
  const summary=dialog.querySelector('#summary');
  summary.replaceChildren();
  terms.textContent='Checking referral…';
  try{
   const quote=await reviewCheckout(pins,current,controller.signal);
   if(version!==revision||!dialog.open)return;
   const label=document.createElement('dt'),price=document.createElement('dd');
   label.textContent='Total before gas';
   price.textContent=String(BigInt(quote.order.price)/1000000000n)+' SUI';
   summary.replaceChildren(label,price);
   displayQuote(result,quote);
   terms.textContent='Simulation only · No funds or NFT will move.';
   timer=setTimeout(()=>{
    if(version===revision){
     clear();
     terms.textContent='Quote expired. Reopen checkout.';
    }
   },quote.order.expires-Date.now()-5000);
   return quote;
  }catch{
   if(version===revision)terms.textContent='Unable to confirm the referral. Reopen checkout.';
  }
 }
 const update=()=>queueMicrotask(()=>{if(dialog.open)void refresh()});
 window.addEventListener('nftree:shopping',update);
 window.addEventListener('nftree:account',update);
 dialog.addEventListener('close',()=>{
  clear();
  window.removeEventListener('nftree:shopping',update);
  window.removeEventListener('nftree:account',update);
 },{once:true});
 return refresh();
}
