import {release,payoutReview,verifyReceipt as verifySole} from './sole-review.js';
import {verifyReceipt as verifyOriginal} from './primary-review.js';
const originalDigest='CkKpztuRFSiczx6KwrFJhPrRBJ9d1vq2VEG4f5sT8JKb';
import { getWallets } from '@mysten/wallet-standard';
import { isValidPersonalMessageSignature } from '@mysten/sui/verify';
import { projectAdmin } from '../public/marketplace/payout-proof.js';

const origin='https://admin.nftree.net';
if(location.origin===origin && window.top===window) start();

function start(){
  const el=id=>document.getElementById(id);
  const status=message=>{el('status').textContent=message};
  const registry=getWallets();
  let wallets=[],active,account,stop,timer,epoch=0;
  const match=list=>Array.from(list??[]).find(a=>a.address===projectAdmin && a.chains?.includes('sui:mainnet'));
  el('address').textContent=projectAdmin;

  let expires=0, request, stale;
  let lookup,receiptExpiry;
  function resetReceipt(){
    lookup?.abort();
    lookup=null;
    clearTimeout(receiptExpiry);
    el('receiptState').textContent='';
    el('verifyReceipt').disabled=false;
  }
  el('receipt').oninput=resetReceipt;
  el('verifyReceipt').onclick=async()=>{
    if(!verified() || el('deployment').hidden || lookup)return;
    clearReview();
    resetReceipt();
    const digest=el('receipt').value.trim();
    const current=lookup=new AbortController();
    const timeout=setTimeout(()=>current.abort(),25000);
    el('verifyReceipt').disabled=true;
    el('receiptState').textContent='Checking the finalized transaction and current owners…';
    try{
      const original=digest===originalDigest;
      const report=(original?'Original market · ':'Single-admin market · ')+
        await (original?verifyOriginal:verifySole)(digest,current.signal);
      if(current!==lookup || !verified() || current.signal.aborted)return;
      el('receiptState').textContent=report;
      receiptExpiry=setTimeout(resetReceipt,120000);
    }catch{
      if(current===lookup)el('receiptState').textContent='Unverified. Check the digest and finality before retrying this lookup. Do not publish again.';
    }finally{
      clearTimeout(timeout);
      if(current===lookup){lookup=null;el('verifyReceipt').disabled=false}
    }
  };
  function verified(){
    return account?.address===projectAdmin && active && Date.now()<expires && !el('adminTools').hidden;
  }
  function clearReview(){
    request?.abort();
    request=null;
    clearTimeout(stale);
    el('rows').replaceChildren();
    el('cost').textContent='—';
    el('releaseState').textContent='Check the contract for current confirmations.';
    el('estimate').disabled=false;
  }
  function closeReview(){
    resetReceipt();
    clearReview();
    el('receipt').value='';
    el('deployment').hidden=true;
    el('loginBody').hidden=false;
  }
  el('showReview').onclick=event=>{
    event.preventDefault();
    if(!verified())return;
    el('owner').textContent=projectAdmin;
    el('receipt').value=release.digest;
    el('loginBody').hidden=true;
    el('deployment').hidden=false;
    el('estimate').focus();
  };
  el('closeReview').onclick=()=>{closeReview();el('showReview').focus()};
  el('estimate').onclick=async()=>{
    if(!verified() || el('deployment').hidden || request)return;
    resetReceipt();
    clearReview();
    const current=request=new AbortController();
    const timeout=setTimeout(()=>current.abort(),30000);
    el('estimate').disabled=true;
    el('releaseState').textContent='Checking ownership and simulating pending confirmations…';
    try{
      const {wallets,checkpoint}=await payoutReview(current.signal);
      if(request!==current || !verified() || current.signal.aborted)return;
      const pending=wallets.filter(w=>!w.confirmed);
      const sui=mist=>Number(mist)/1e9+' SUI';
      el('cost').textContent=(4-pending.length)+' of 4 confirmed';
      el('releaseState').textContent='Paused and empty · Checkpoint '+checkpoint+
        (pending.length?' · Estimated gas for remaining confirmations '+sui(pending.reduce((n,w)=>n+w.mist,0)):'');
      const deadline=Date.now()+120000;
      for(const w of wallets){
        const box=document.createElement('details');
        const title=document.createElement('summary');
        title.textContent=w.role+' · …'+w.address.slice(-4).toUpperCase()+' · '+(w.confirmed?'Confirmed':'Pending');
        const address=document.createElement('code');
        address.textContent=w.address;
        box.append(title,address);
        if(!w.confirmed){
          const note=document.createElement('p');
          note.textContent='Estimated gas '+sui(w.mist)+' from this wallet.';
          box.name='payout-review';
          const shared=active.accounts?.some(a=>a.address===w.address && a.chains?.includes('sui:mainnet'));
          const ready=shared && typeof active.features['sui:signTransaction']?.signTransaction==='function';
          const hint=document.createElement('p');
          hint.className='hold';
          hint.textContent=!shared ? 'This address is not shared with this tab. Keep 45C4 connected. You can still rehearse the review.' :
            ready ? 'Address shared. Your wallet supports separate signing.' : 'Separate signing unavailable in this wallet.';
          const action=document.createElement('p');
          action.textContent='Simulation only · Confirm '+w.role+' on Sui mainnet. Gas limit '+sui(w.budgetMist)+'. No sale, payment or NFT transfer.';
          const target=document.createElement('code');
          target.textContent=release.pkg+'::dual::confirm_payout';
          const market=document.createElement('code');
          market.textContent='Market '+release.market;
          const digest=document.createElement('code');
          digest.textContent=w.digest;
          const label=document.createElement('label');
          label.textContent='Enter the last six characters of this unsigned digest to rehearse';
          const input=document.createElement('input');
          input.maxLength=6;
          input.autocomplete='off';
          input.autocapitalize='none';
          input.spellcheck=false;
          label.append(input);
          const review=document.createElement('button');
          review.textContent='Rehearse confirmation';
          review.disabled=true;
          const result=document.createElement('p');
          result.setAttribute('role','status');
          function reset(){
            input.value='';
            review.disabled=true;
            result.textContent='';
          }
          box.ontoggle=()=>{if(!box.open)reset()};
          const valid=()=>verified() && box.isConnected && box.open && Date.now()<deadline &&
            input.value===w.digest.slice(-6);
          input.oninput=()=>{
            review.disabled=!valid();
            result.textContent=input.value.length===6 && review.disabled?'Digest does not match. Check capitalization.':'';
          };
          review.onclick=()=>{
            if(!valid()){reset();return}
            reset();
            result.textContent='Rehearsal complete for '+w.role+'. Still pending. Nothing signed or sent.';
          };
          box.append(note,hint,action,target,market,digest,label,review,result);
          for(const caption of ['Sign with Slush','Submit confirmation']){
            const control=document.createElement('button');
            control.disabled=true;
            control.textContent=caption+' · Disabled';
            box.append(control);
          }
        }
        el('rows').append(box);
      }
      stale=setTimeout(clearReview,120000);
    }catch{
      if(request===current)el('releaseState').textContent='Could not verify the paused setup or gas. No transaction was sent.';
    }finally{
      clearTimeout(timeout);
      if(request===current){request=null;el('estimate').disabled=false}
    }
  };
  window.addEventListener('focus',()=>{
    if(expires && Date.now()>=expires)lock('Verification expired. Connect again.');
  });
  function discover(){
    if(active)return;
    const preferred=wallets[el('provider').selectedIndex];
    wallets=registry.get().filter(w=>w.features['standard:connect']?.connect &&
      w.features['sui:signPersonalMessage']?.signPersonalMessage && w.features['standard:events']?.on);
    el('provider').replaceChildren(...wallets.map((w,i)=>new Option(w.name,String(i))));
    const pick=wallets.includes(preferred)?preferred:wallets.find(w=>/slush/i.test(w.name));
    if(pick)el('provider').selectedIndex=wallets.indexOf(pick);
    el('provider').disabled=el('connect').disabled=!wallets.length;
    status(wallets.length?'Select your wallet and connect 45C4.':'Unlock Slush or enable its extension and refresh.');
  }
  function lock(message){
    expires=0;
    closeReview();
    el('adminTools').hidden=true;
    epoch++;
    clearTimeout(timer);
    active=account=null;
    stop?.();stop=null;
    el('verify').hidden=el('lock').hidden=true;
    el('connect').hidden=false;
    discover();
    status(message);
  }
  el('lock').onclick=()=>lock('Locked. Your wallet permissions are unchanged.');
  el('connect').onclick=async()=>{
    const w=wallets[el('provider').selectedIndex];
    if(!w||active)return;
    const ticket=++epoch;
    active=w;
    el('provider').disabled=el('connect').disabled=true;
    el('lock').hidden=false;
    timer=setTimeout(()=>lock('Connection expired. Connect again.'),120000);
    status('Choose the account ending in 45C4 in your wallet.');
    try{
      let latest;
      stop=w.features['standard:events'].on('change',event=>{
        if(ticket!==epoch||!Array.isArray(event.accounts))return;
        latest=event.accounts;
        if(account&&!match(latest))lock('Admin account access changed. Connect again.');
        else if(account)clearReview();
      });
      const result=match(w.accounts)?null:await w.features['standard:connect'].connect({silent:false});
      if(ticket!==epoch)return;
      const list=latest??result?.accounts??w.accounts;
      account=match(list);
      if(!account)return lock('Admin 45C4 was not shared. Check the permissions for admin.nftree.net only. Leave nftree.net connected.');
      el('connect').hidden=true;
      el('verify').hidden=el('verify').disabled=false;
      status('45C4 connected. Confirm the free personal message to verify ownership.');
    }catch{if(ticket===epoch)lock('Connection cancelled or unavailable. Try again.')}
  };
  el('verify').onclick=async()=>{
    if(!account||!active||el('verify').disabled)return;
    const ticket=epoch;
    el('verify').disabled=true;
    status('Check the domain and address in your wallet. Approve only a personal message.');
    try{
      const until=Date.now()+90000;
      const message=new TextEncoder().encode([
        'NFTree admin wallet check',origin,'Sui mainnet',projectAdmin,
        'Read-only identity check in this tab. No payout, transfer or account changes.',
        'Expires '+new Date(until).toISOString(),'Nonce '+crypto.randomUUID()
      ].join('\n'));
      const {signature}=await active.features['sui:signPersonalMessage'].signPersonalMessage({account,message:message.slice()});
      if(ticket!==epoch)return;
      const valid=await isValidPersonalMessageSignature(message,signature,{address:projectAdmin});
      if(ticket!==epoch)return;
      if(!valid||Date.now()>=until)throw Error();
      clearTimeout(timer);
      timer=setTimeout(()=>lock('Verification expired. Connect again.'),600000);
      el('verify').hidden=true;
      expires=Date.now()+600000;
      el('adminTools').hidden=false;
      status('Admin 45C4 verified. Choose a tool above. Inventory and reports require separate verification.');
    }catch{if(ticket===epoch)lock('Message cancelled, expired or unverifiable. Connect again.')}
  };
  clearReview();
  registry.on('register',discover);
  registry.on('unregister',()=>lock('Wallet list changed. Connect again.'));
  window.addEventListener('pagehide',()=>lock('Locked.'));
  discover();
}
