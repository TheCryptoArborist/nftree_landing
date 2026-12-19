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
 buy.disabled=false;check.disabled=false;
 return new Promise(resolve=>{
   let live=true;
   const ready=()=>live&&dialog.open&&current();
   function finish(go=false){
    if(!live)return;
    live=false;clearInterval(timer);
    dialog.oncancel=null;
    dialog.close();
    resolve(go===true&&current());
   }
   const timer=setInterval(()=>{if(!current())finish()},300);
   dialog.oncancel=e=>{e.preventDefault();finish()};
   $('poolClose').onclick=()=>finish();
   link.onclick=()=>finish();
   buy.onclick=()=>finish(true);
   check.onclick=async()=>{
    if(!ready())return finish();
    check.disabled=true;buy.disabled=true;
    $('poolAddress').textContent='';
    status.textContent='Verify the read-only message in your wallet…';
    try{
     const b=await readPool(wallet,'poolPreview',sign,ready);
     if(!ready())return finish();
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
