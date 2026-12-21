import {approved,preparePayout,withinWindow,closes} from './payout-release.js';
import {getWallets} from '@mysten/wallet-standard';
import {destinations,roles} from '../public/marketplace/payout-proof.js';
import {payoutReview,release} from './sole-review.js';

if(location.origin==='https://admin.nftree.net' && window.top===window) start();

function start(){
  const $=id=>document.getElementById(id);
  const registry=getWallets();
  $('window').textContent='Slush controls close '+new Date(closes).toLocaleString()+'. A signature can remain valid after closing. Never share it.';
  if(!withinWindow())$('window').textContent='Signing window closed. Status checks remain available.';
  const role=$('role');
  let wallet, unsubscribe, request, timer, deadline=0, generation=0;
  destinations.forEach((address,i)=>role.add(new Option(roles[i]+' · '+address.slice(-4).toUpperCase(),address)));
  role.disabled=false;
  $('market').textContent=release.market;
  $('target').textContent=release.pkg+'::dual::confirm_payout';

  let action, reviewSession;
  function clear(message=''){
    reviewSession?.abort();
    action=null;
    $('sign').disabled=$('submit').disabled=true;
    $('sign').textContent='Sign with Slush · Disabled';
    $('submit').textContent='Submit confirmation · Disabled';
    $('suffix').disabled=false;
    request?.abort();
    request=null;
    clearTimeout(timer);
    deadline=0;
    $('review').hidden=true;
    for(const id of ['cost','digest','result']) $(id).textContent='';
    $('suffix').value='';
    $('rehearse').disabled=true;
    $('status').textContent=message;
    $('simulate').disabled=!destinations.includes(role.value);
  }
  function refresh(){
    generation++;
    const accounts=wallet?.accounts??[];
    const matches=destinations.filter(address=>accounts.some(a=>a.address===address && a.chains?.includes('sui:mainnet')));
    role.value=matches.length===1?matches[0]:'';
    $('connect').hidden=!wallet || accounts.length>0;
    $('connect').disabled=false;
    role.onchange();
  }
  role.onchange=()=>{
    clear();
    $('address').textContent=role.value;
    try{
      const prior=localStorage.getItem('nftree:confirm:'+role.value);
      if(prior)$('status').textContent='Previous attempt · '+prior+'. Check status before doing anything else.';
    }catch{/* Signing remains locked without storage. */}
    const accounts=wallet?.accounts??[];
    const match=accounts.some(a=>a.address===role.value && a.chains?.includes('sui:mainnet'));
    $('sharing').textContent=match?'Slush shares this address on Sui mainnet. Ownership has not been verified.':
      accounts.length?'Preview only. Keep your existing Slush connection. Choose a role without switching accounts.':
      'Preview any role without connecting a wallet. If Slush asks to replace an account, cancel.';
  };
  function discover(){
    unsubscribe?.();
    wallet=registry.get().find(w=>/^Slush\b/i.test(w.name) && w.features['standard:connect']?.connect && w.features['standard:events']?.on);
    unsubscribe=wallet?.features['standard:events'].on('change',refresh);
    refresh();
  }
  $('connect').onclick=async()=>{
    if(!wallet || wallet.accounts.length || $('connect').disabled)return;
    clear();
    const ticket=++generation;
    $('connect').disabled=true;
    try{
      await wallet.features['standard:connect'].connect({silent:false});
      if(ticket===generation)refresh();
    }catch{
      if(ticket===generation){
        refresh();
        $('status').textContent='Connection unavailable. You can still preview a role.';
      }
    }
  };
  $('simulate').onclick=async()=>{
    const address=role.value;
    if(request || !destinations.includes(address))return;
    clear('Verifying the paused market and checking this wallet…');
    const current=request=new AbortController();
    $('simulate').disabled=true;
    timer=setTimeout(()=>clear('Check timed out. Please retry.'),30000);
    try{
      const {wallets,checkpoint}=await payoutReview(current.signal,address,approved?preparePayout:undefined);
      if(current!==request || address!==role.value)return;
      const row=wallets.find(w=>w.address===address);
      if(row.confirmed)return clear('Already confirmed at checkpoint '+checkpoint+'. No action needed.');
      if(!wallets[0].confirmed && address!==destinations[0])return clear('Locked until Tree Treasury E77F confirms on-chain. Market paused.');
      if(!row.digest || !Number.isSafeInteger(row.mist) || row.budgetMist!==10000000)throw Error();
      clear('Pending · Market paused · Checkpoint '+checkpoint+' · Review expires in two minutes.');
      if(!withinWindow() || !row.action)return clear('Pending. Signing window unavailable. Market paused.');
      if(approved){
        const session=reviewSession=new AbortController();
        action=()=>row.action({wallet,signal:session.signal,sign:$('sign'),submit:$('submit'),
          current:()=>reviewSession===session && role.value===address && Date.now()<deadline &&
            $('digest').textContent===row.digest,
          report:message=>{$('result').textContent=message},complete:clear});
      }
      $('cost').textContent=(row.mist/1e9).toFixed(9)+' SUI';
      $('digest').textContent=row.digest;
      $('review').hidden=false;
      deadline=Math.min(Date.now()+120000,closes);
      timer=setTimeout(()=>clear('Review expired. Check status again.'),Math.max(0,deadline-Date.now()));
    }catch{
      if(current===request)clear('Unable to verify status or gas. Nothing was submitted. Try again.');
    }
  };
  function valid(){
    return withinWindow() && !$('review').hidden && Date.now()<deadline && $('suffix').value===$('digest').textContent.slice(-6);
  }
  $('suffix').oninput=()=>{
    $('rehearse').disabled=!valid();
    $('result').textContent=!valid() && $('suffix').value.length===6?'Check the six characters and capitalization.':'';
  };
  $('rehearse').onclick=()=>{
    if(!valid())return;
    $('suffix').value='';
    $('rehearse').disabled=true;
    if(approved && action){
      $('suffix').disabled=true;
      $('result').textContent='Only sign the reviewed confirmation. Submission is separate.';
      action();
      return;
    }
    clear('Controls unavailable.');
  };
  registry.on('register',discover);
  registry.on('unregister',discover);
  window.addEventListener('pagehide',()=>{generation++;clear()});
  window.addEventListener('pageshow',e=>{if(e.persisted)discover()});
  discover();
}
