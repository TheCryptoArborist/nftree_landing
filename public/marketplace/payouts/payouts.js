import { watchShared, sharedAccounts } from './shared-accounts.js';
import { providers } from '../admin/session.js';
import { SUI_NETWORK } from '../protocol.js';
import { destinations } from '../allocation.js';
import { projectAdmin, roles, payoutMessage } from '../payout-proof.js';

import {adminOrigin, readReport} from '../admin-report.js';
const isolated=location.origin===adminOrigin;
let expiry;
const $=id=>document.getElementById(id);
const registry=window.NFTreeAdminRegistry;
let wallets=[], watcher, generation=0, selected, connected, snapshot;
const role=address=>address===projectAdmin ? 'Admin · view dates' : roles[destinations.indexOf(address)];
const short=address=>address.slice(0,8)+'…'+address.slice(-6);
function show(records) {
  $('roles').replaceChildren(...roles.map((name,i)=>{
    const li=document.createElement('li'), code=document.createElement('code'), date=document.createElement('span');
    code.textContent=destinations[i];
    const record=records?.find(r=>r.role_id===i && r.wallet===destinations[i]);
    date.textContent=record ? new Date(record.verified_at).toLocaleString() : selected?.address===projectAdmin && records ? 'Pending' : '';
    li.append(date,name,code);
    if (selected?.address===destinations[i]) {
      li.className='selected';
      if (!record) date.textContent='Selected';
    } else if (!records && snapshot?.matches.some(a=>a.address===destinations[i])) {
      date.textContent='Available in account menu';
    }
    return li;
  }));
}
function adminTools(visible) {
  $('inventoryLink').hidden=$('settlementsLink').hidden=!visible;
}
function choose() {
  adminTools(false);
  clearTimeout(expiry);
  generation++;
  selected=snapshot?.matches.find(a=>a.address===$('account').value);
  const address=selected?.address;
  $('address').textContent=address || (snapshot?.list.length===1 ? snapshot.list[0].address : '');
  $('sign').disabled=!selected;
  $('sign').textContent=address===projectAdmin ? 'Sign to view verification dates' :
    address ? 'Sign to verify '+role(address) : 'Sign to verify wallet';
  $('hint').textContent='Each address signs separately. The admin account can view all four verification dates.';
  $('status').textContent=!connected ? 'Enable Slush or another Sui wallet, then choose Find wallets.' :
    !snapshot.list.length ? 'Connect your wallet and allow NFTree.net to see the payout account on Sui mainnet.' :
    !snapshot.matches.length ? 'No payout or admin address shared. In '+connected.name+
      ', allow NFTree.net to access the listed account, then click Reconnect wallet.' :
    !selected ? 'Choose the account you want to use above.' :
    address===projectAdmin ? 'Admin access only. Choose a payout account to verify it.' :
    'Check the highlighted address, then click the sign button below.';
  if(isolated){
    $('status').textContent=$('status').textContent.replace('NFTree.net','admin.nftree.net');
    if(address===projectAdmin)$('status').textContent='Admin selected. Sign to view previously recorded dates.';
  }
  show();
}
function render(next) {
  snapshot=next;
  const select=$('account');
  const {matches,list}=next;
  select.replaceChildren(...matches.map(a=>new Option(role(a.address)+' · '+short(a.address),a.address)));
  if (matches.length!==1) select.prepend(new Option(matches.length ? 'Choose an account' :
    list.length ? 'No matching account' : 'No account shared',''));
  select.selectedIndex=0;
  select.disabled=matches.length<2;
  $('connect').textContent=list.length ? 'Reconnect wallet' : 'Connect wallet';
  $('connect').disabled=!connected;
  choose();
}
function observe() {
  watcher?.stop();
  watcher=null;
  connected=wallets[$('provider').selectedIndex];
  if (connected) watcher=watchShared(connected,render);
  else render(sharedAccounts(null));
}
function detect() {
  wallets=registry ? providers(registry) : [];
  $('provider').replaceChildren(...wallets.map((w,i)=>new Option(w.name,i)));
  const preferred=wallets.includes(connected) ? connected : wallets.find(w=>sharedAccounts(w).matches.length);
  if (preferred) $('provider').selectedIndex=wallets.indexOf(preferred);
  observe();
}
async function api(fields) {
  const response=await fetch('/.netlify/functions/nftree-partners',{method:'POST',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(16000),
    body:JSON.stringify({...fields,network:SUI_NETWORK})});
  const data=await response.json();
  if (!response.ok || data.network!==SUI_NETWORK) throw Error('Verification unavailable');
  return data;
}
$('connect').onclick=async()=>{
  if (!connected) return;
  adminTools(false);
  const current=++generation;
  $('connect').disabled=$('sign').disabled=$('account').disabled=true;
  $('status').textContent='Allow the payout account in '+connected.name+'.';
  try {
    await connected.features['standard:connect'].connect();
    if (generation===current) watcher.refresh(true);
  } catch {
    if (generation!==current) return;
    watcher.refresh(true);
    if (!selected) $('status').textContent='Connection cancelled. Unlock your wallet and allow the payout account.';
  }
};
$('account').onchange=choose;
$('sign').onclick=async()=>{
  if(window.top!==window || (!isolated && location.origin!=='https://nftree.net'))return;
  const before=generation;
  watcher?.refresh();
  if (before!==generation || !selected || $('sign').disabled) return;
  const current=generation, account=selected, app=connected, wallet=account.address;
  adminTools(false);
  const purpose=wallet===projectAdmin?'payoutStatus':'payoutProof';
  const valid=()=>current===generation && sharedAccounts(app).key===snapshot.key;
  $('sign').disabled=true;
  try {
    if(isolated){
      clearTimeout(expiry);show();
      $('status').textContent='Check the read-only message in your wallet.';
      const data=await readReport(wallet,purpose,body=>app.features['sui:signPersonalMessage'].signPersonalMessage({
        account,message:new TextEncoder().encode(body)}),valid);
      if(!valid())return;
      const view=purpose==='payoutStatus';
      show(view?data.records:[{wallet,role_id:destinations.indexOf(wallet),verified_at:data.verifiedAt}]);
      $('hint').textContent=view?'Recorded verification dates. Pending means no saved proof.':'Session proof only. No date was saved.';
      $('status').textContent=view?'Recorded dates loaded.':'Wallet control verified for this session.';
      adminTools(view);
      expiry=setTimeout(()=>{if(valid())choose()},600000);
      return;
    }
    $('status').textContent='Preparing a single-use message…';
    const challenge=await api({action:'payoutChallenge',wallet,purpose});
    if (!valid() || challenge.wallet!==wallet || challenge.purpose!==purpose ||
        !(Date.parse(challenge.expires)>Date.now()) || Date.parse(challenge.expires)>Date.now()+310000) throw Error();
    const message=new TextEncoder().encode(payoutMessage(challenge));
    $('status').textContent='Review the personal message in your wallet.';
    const {signature}=await app.features['sui:signPersonalMessage'].signPersonalMessage({account,message});
    if (!valid()) throw Error();
    const data=await api({action:'verify',wallet,nonce:challenge.nonce,signature});
    if (!valid() || data.payments!==false) throw Error();
    if (purpose==='payoutStatus') {
      show(data.records);
      adminTools(true);
      clearTimeout(expiry);
      expiry=setTimeout(()=>{if(valid())choose()},600000);
      $('hint').textContent=data.records.length+' of 4 wallets have signed. Dates show the latest recorded proof.';
    } else if (data.wallet===wallet && data.verifiedAt) {
      show([{wallet,role_id:destinations.indexOf(wallet),verified_at:data.verifiedAt}]);
      $('hint').textContent='Only your proof is shown.';
    } else throw Error();
    $('status').textContent=purpose==='payoutStatus'?'Status refreshed.':'Proof recorded. No funds moved.';
  } catch { if (current===generation) $('status').textContent='Could not confirm verification. Check the selected account and try again.'; }
  finally { watcher?.refresh(); if (current===generation) $('sign').disabled=false; }
};
if ((isolated || location.origin==='https://nftree.net') && window.top===window) {
  if(isolated)setInterval(()=>watcher?.refresh(),1000);
  $('refresh').onclick=detect;
  $('provider').onchange=observe;
  window.addEventListener('focus',()=>watcher?.refresh());
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) watcher?.refresh(); });
  window.addEventListener('pagehide',()=>{ watcher?.stop(); connected=null; render(sharedAccounts(null)); });
  window.addEventListener('pageshow',e=>{ if (e.persisted) detect(); });
  registry?.on('register',()=>{ if (!connected) detect(); });
  registry?.on('unregister',detect);
  detect();
} else document.body.textContent='Open this page directly on NFTree.net.';
