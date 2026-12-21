import {compatible} from './primary-signing.js';
import {checksum,reviewRelease,verifyReceipt as verifySole} from './sole-review.js';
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

  let expires=0, request, stale, proposal;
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
  function matches(){
    return verified() && proposal && Date.now()<proposal.result.validUntil &&
      !proposal.confirmed && el('digest').textContent===proposal.result.digest &&
      el('confirmCode').value===proposal.result.digest.slice(-6);
  }
  el('confirmCode').oninput=()=>{el('confirmReview').disabled=!matches()};
  el('confirmReview').onclick=()=>{
    if(!matches())return;
    proposal.confirmed=proposal.result.digest;
    el('confirmReview').disabled=el('confirmCode').disabled=true;
    el('confirmed').textContent='Review confirmed for this digest only. Nothing signed or submitted.';
  };
  function clearReview(){
    el('confirmCode').value=el('confirmed').textContent='';
    el('confirmCode').disabled=false;
    el('confirmReview').disabled=true;
    el('submitRelease').disabled=true;
    clearTimeout(stale);
    proposal?.controller.abort();
    proposal=null;
    el('signing').hidden=true;
    el('signRelease').disabled=true;
    el('digest').textContent=el('walletCheck').textContent='';
    el('estimate').textContent='Check release & estimate gas';
    request?.abort();
    request=null;
    el('estimate').disabled=false;
    el('cost').textContent='—';
    el('releaseState').textContent='Run a check for a fresh estimate.';
  }
  function closeReview(){
    resetReceipt();
    el('receipt').value='';
    clearReview();
    el('deployment').hidden=true;
    el('loginBody').hidden=false;
  }
  function verified(){
    return account?.address===projectAdmin && active && Date.now()<expires && !el('adminTools').hidden;
  }
  el('showReview').onclick=event=>{
    event.preventDefault();
    if(!verified())return;
    el('owner').textContent=projectAdmin;
    el('checksum').textContent=checksum;
    el('loginBody').hidden=true;
    el('deployment').hidden=false;
    el('estimate').focus();
  };
  el('closeReview').onclick=()=>{closeReview();el('showReview').focus()};
  el('estimate').onclick=async()=>{
    if(!verified() || el('deployment').hidden || request)return;
    clearReview();
    resetReceipt();
    const current=request=new AbortController();
    const timeout=setTimeout(()=>current.abort(),25000);
    el('estimate').disabled=true;
    el('releaseState').textContent='Checking bytecode, ownership and gas…';
    try{
      const result=await reviewRelease(current.signal);
      if(request!==current || !verified())return;
      if(current.signal.aborted || Date.now()>=result.validUntil)throw Error();
      el('cost').textContent=result.cost;
      el('releaseState').textContent='Paused and empty. No dual module found in '+result.inspected+' packages with upgrade rights held by 45C4. Checkpoint '+result.checkpoint+' · '+new Date().toLocaleTimeString();
      el('estimate').textContent='Refresh estimate';
      proposal={controller:current,result};
      el('digest').textContent=result.digest;
      el('walletCheck').textContent=compatible(active,account)
        ? 'Wallet reports support for signing without submission.'
        : 'Signing support for 45C4 could not be confirmed. Review only.';
      el('signing').hidden=false;
      stale=setTimeout(clearReview,result.validUntil-Date.now());
    }catch(error){
      if(current===request)el('releaseState').textContent=error.message==='duplicate'
        ? 'A dual module already exists. Check ownership below before continuing.'
        : error.message==='funding' ? '45C4 needs a 2 SUI address balance for this simulation. Nothing was spent.' :
        'Could not verify the release and gas. Retry before proceeding. No transaction was sent.';
    }finally{
      clearTimeout(timeout);
      if(current===request){request=null;el('estimate').disabled=false}
    }
  };
  window.addEventListener('focus',()=>{
    if(expires && Date.now()>=expires)lock('Verification expired. Connect again.');
    else if(proposal && Date.now()>=proposal.result.validUntil)clearReview();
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
