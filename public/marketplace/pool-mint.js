import {accepting,pilotPair} from './pool-pilot.js';
import {pendingSale,checkReceipt} from './pool-capture.js';
import {readPool} from './pool-read.js';
import {poolPrice,allocation} from './allocation.js';
import {validCode} from './protocol.js?v=5';

export function reviewMint({wallet,sign,current,price,pilot=false}){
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
 $('poolNotice').textContent='This purchase earns no referral commission. Pool payouts are not active yet.';
 buy.textContent='Continue without commission';
 check.textContent='Check my referrer';
 buy.disabled=pilot;check.disabled=false;
 if(pilot){
  $('poolNotice').textContent='Tracking pilot · 25 SUI plus gas. A verified purchase records 1 SUI pending for your permanent referrer. Payouts are disabled. Signing the review uses your one pilot slot even if you cancel the purchase.';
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
    resolve(go===true&&current()?(pilot?reviewed:true):false);
   }
   const timer=setInterval(()=>{if(!current())finish()},300);
   dialog.oncancel=e=>{e.preventDefault();finish()};
   $('poolClose').onclick=()=>finish();
   link.onclick=()=>finish();
   buy.onclick=()=>finish(true);
   const pending=pilot&&pendingSale(wallet);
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
   if(pilot&&!accepting()){
    check.disabled=true;
    status.textContent='The pilot is closed. No new purchase was started.';
    dialog.showModal();return;
   }
   check.onclick=async()=>{
    if(!ready())return finish();
    reviewed=null;check.disabled=true;buy.disabled=true;
    $('poolAddress').textContent='';
    status.textContent='Verify the read-only message in your wallet…';
    try{
     const b=await readPool(wallet,'poolPreview',sign,ready);
     if(!ready())return finish();
     if(pilot){
      reviewed=null;
      if(!b){status.textContent='A permanent referrer is required for this pilot. Open Manage referrals.';return}
      const matched=await pilotPair(wallet,b.recipient);
      if(!ready())return finish();
      if(!matched){
       status.textContent='Your permanent referrer differs from the one selected for this pilot. No purchase was started. Your binding is unchanged.';
       return;
      }
      if(!accepting()){status.textContent='Pilot closed. Nothing was submitted.';return}
      reviewed={buyer:wallet,recipient:b.recipient};
      $('poolAddress').textContent=b.recipient;
      status.textContent='Your permanent referrer is shown below. Check the address before signing.';
      buy.disabled=false;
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
