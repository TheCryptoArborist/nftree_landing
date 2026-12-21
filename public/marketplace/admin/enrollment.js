import {adminText} from '../enrollment-message.js';
import {market,listing} from '../paused-listing.js?v=2';
import {validWallet} from '../protocol.js';
import {admin} from './model.js?v=6';
import {accounts} from './session.js?v=2';

export function mountEnrollment(panel,wallet,valid,signal){
 const account=()=>accounts(wallet).find(a=>a.address===admin);
 const active=()=>location.origin==='https://admin.nftree.net'&&!signal.aborted&&valid()&&account();
 if(!active())return;
 const el=(tag,text)=>Object.assign(document.createElement(tag),{textContent:text});
 const title=el('summary','Buyer enrollment · #2501');
 const label=el('label','Buyer consent receipt');
 const input=el('input','');
 input.placeholder='NFT2501.…';
 input.autocomplete='off';
 input.spellcheck=false;
 input.maxLength=180;
 label.append(input);
 const check=el('button','Verify with 45C4'),clear=el('button','Clear');
 check.disabled=true;
 clear.className='ghost';
 const buttons=el('div','');
 buttons.className='tools';
 buttons.append(check,clear);
 const status=el('p',''),result=el('dl','');
 status.setAttribute('role','status');
 panel.replaceChildren(title,el('small','45C4 · Review only · 25 SUI'),
   el('p','Use the receipt from the buyer’s original wallet. Enrollment would be public across the marketplace. The referral would be permanent.'),
   label,buttons,status,result,el('p','Personal message only. Enrollment and payment submission are disabled.'));
 panel.hidden=false;
 let version=0,timer;
 function reset(){
   version++; clearTimeout(timer);
   input.value=''; result.replaceChildren(); status.textContent='';check.disabled=true;
 }
 clear.onclick=reset;
 panel.ontoggle=()=>{if(!panel.open)reset()};
 signal.addEventListener('abort',()=>{reset();panel.hidden=true;panel.open=false;panel.replaceChildren();panel.ontoggle=null},{once:true});
 input.oninput=()=>{
   const value=input.value.trim();
   reset(); input.value=value;
   if(!value)return;
   try{adminText(value,Date.now());check.disabled=false;}
   catch{status.textContent='Enter a complete, unexpired receipt.';}
 };
 check.onclick=async()=>{
   const receipt=input.value;
   reset();
   const attempt=version;
   const current=()=>attempt===version&&panel.open&&active();
   if(!current())return;
   try{
     const time=Date.now(),text=adminText(receipt,time);
     status.textContent='Verify the read-only message in 45C4.';
     const {signature}=await wallet.features['sui:signPersonalMessage'].signPersonalMessage({
       account:account(),message:new TextEncoder().encode(text)});
     if(!current())return;
     adminText(receipt,time);
     status.textContent='Checking consent, referral and custody…';
     const response=await fetch('/enrollment-review',{method:'POST',cache:'no-store',redirect:'error',
       headers:{'Content-Type':'application/json'},signal:AbortSignal.any([signal,AbortSignal.timeout(16000)]),
       body:JSON.stringify({action:'inspectEnrollment',receipt,time,signature})});
     if(!response.ok)throw Error();
     const r=await response.json();
     if(!current())return;
     adminText(receipt,time);
     if(r.admin!==admin||r.market!==market||r.listing!==listing||r.serial!=='2'||r.previewOnly!==true||
       r.paused!==true||r.payments!==false||!validWallet(r.buyer)||r.root!==r.buyer||!validWallet(r.recipient)||
       r.buyer===r.recipient||r.referralMist!=='1000000000'||r.nonce!==receipt.split('.')[2]||
       r.until!==Number(receipt.split('.')[1])||!Number.isSafeInteger(r.checkpoint)||!Number.isSafeInteger(r.expires)||
       r.expires<=Date.now()||r.expires>r.until||r.expires>Date.now()+65000)throw Error();
     status.textContent='Consent and referral verified · Market paused';
     for(const [name,value] of [['Buyer',r.buyer],['Permanent referrer',r.recipient],['4% of 25 SUI','1 SUI on an eligible sale'],
       ['Checkpoint',r.checkpoint],['Review expires',new Date(r.expires).toLocaleTimeString()]]){
       result.append(el('dt',name),el('dd',value));
     }
     timer=setTimeout(()=>{reset();status.textContent='Review expired. Verify again.'},r.expires-Date.now());
   }catch{
     if(current()){reset();status.textContent='Review blocked. Check the wallet, receipt and existing referral. Nothing was submitted.'}
   }
 };
}
