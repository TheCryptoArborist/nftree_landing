import {trackPoolSales,pendingSale,checkReceipt} from './pool-capture.js';
import {readPool} from './pool-read.js';
import {poolPrice,allocation} from './allocation.js';
import {validCode} from './protocol.js?v=5';

export function reviewMint({wallet,sign,current,price}){
 const dialog=document.getElementById('poolReview');
 if(dialog.open||!current())return Promise.resolve(false);
 const $=id=>dialog.querySelector('#'+id);
 const status=$('poolStatus'),check=$('poolCheck'),buy=$('poolContinue'),link=$('poolManage');
 const via=new URL(location.href).searchParams.get('via');
 link.href=validCode(via)?'/marketplace/?via='+via+'#referrals':'/#referrals';
 $('poolBuyer').textContent=wallet;
 $('poolTotal').textContent=price;
 status.textContent='Check your permanent referrer with a free personal signature. This won’t register or change a referrer.';
 $('poolAddress').textContent='';
 let reviewed=null;
 buy.disabled=trackPoolSales;check.disabled=false;
 if(trackPoolSales){
  $('poolNotice').textContent='Check your permanent referral before purchase. A qualifying referral earns 1 SUI from the 25 SUI price after treasury settlement.';
  buy.textContent='Review purchase';
  check.textContent='Check my referrer';
 }
 return new Promise(resolve=>{
   let live=true;
   const ready=()=>live&&dialog.open&&current();
   function finish(go=false){
    if(!live)return;
    live=false;clearInterval(timer);
    dialog.oncancel=null;
    dialog.close();
    resolve(go===true&&current()?(trackPoolSales?reviewed:true):false);
   }
   const timer=setInterval(()=>{if(!current())finish()},300);
   dialog.oncancel=e=>{e.preventDefault();finish()};
   $('poolClose').onclick=()=>finish();
   link.onclick=()=>finish();
   buy.onclick=()=>finish(true);
   const pending=trackPoolSales&&pendingSale(wallet);
   if(pending){
    status.textContent='Previous purchase awaiting confirmation. Do not purchase again.';
    $('poolAddress').textContent=pending;
    check.textContent='Check purchase receipt';
    check.onclick=async()=>{
     check.disabled=true;
     try{
      await checkReceipt(wallet,pending);
      if(ready())status.textContent='Purchase recorded. Close this review. No new order was placed.';
     }catch{if(ready()){status.textContent='Still unconfirmed. Check the digest before retrying.';check.disabled=false}}
    };
    dialog.showModal();
    return;
   }
   check.onclick=async()=>{
    if(!ready())return finish();
    check.disabled=true;buy.disabled=true;
    $('poolAddress').textContent='';
    status.textContent='Verify the read-only message in your wallet…';
    try{
     const b=await readPool(wallet,'poolPreview',sign,ready);
     if(!ready())return finish();
     if(trackPoolSales){
      reviewed={buyer:wallet,recipient:b?.recipient??null};
      $('poolAddress').textContent=reviewed.recipient||'';
      status.textContent=b?'Permanent referrer confirmed. Sign the review, then approve the 25 SUI purchase.':
        validCode(via)?'Confirm the referral in Manage referrals before continuing.':'Direct purchase. No referral commission.';
      buy.disabled=!b&&validCode(via);
      return;
     }
     const example=Number(allocation(poolPrice,true).referral)/1e9;
     status.textContent=b?'Permanent referrer confirmed. Once enabled, a qualifying 25 SUI purchase would earn them '+example+' SUI.':
      validCode(via)?'This invitation is not bound. Use Manage referrals to confirm it before a future eligible purchase.':
      'No permanent referrer is bound to this wallet.';
     $('poolAddress').textContent=b?.recipient||'';
     buy.disabled=false;
    }catch{
     if(ready())status.textContent='Referral check incomplete. Retry or close this review. No purchase was requested.';
    }finally{if(ready())check.disabled=false}
   };
   dialog.showModal();
 });
}
