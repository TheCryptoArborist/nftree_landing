import { accounts, providers } from '../admin/session.js';
import { SUI_NETWORK } from '../protocol.js';
import { destinations } from '../allocation.js';
import { projectAdmin, roles, payoutMessage } from '../payout-proof.js';

const $=id=>document.getElementById(id);
const registry=window.NFTreeAdminRegistry;
const eligible=[...destinations,projectAdmin];
let wallets=[], stop, generation=0, selected, connected;
function show(records) {
  $('roles').replaceChildren(...roles.map((name,i)=>{
    const li=document.createElement('li'), code=document.createElement('code'), date=document.createElement('span');
    code.textContent=destinations[i];
    const record=records?.find(r=>r.role_id===i && r.wallet===destinations[i]);
    date.textContent=record ? new Date(record.verified_at).toLocaleString() : selected?.address===projectAdmin && records ? 'Pending' : '';
    li.append(date,name,code);
    if (selected?.address===destinations[i]) li.className='selected';
    return li;
  }));
}
function clear(message='') {
  generation++;
  stop?.();
  stop=selected=connected=null;
  $('account').replaceChildren();
  $('status').textContent=message;
  $('sign').hidden=true;
  $('sign').disabled=false;
  $('connect').disabled=!wallets.length;
  $('hint').textContent='Connect the project admin wallet and sign to see verification dates.';
  show();
}
function detect() {
  wallets=registry ? providers(registry) : [];
  $('provider').replaceChildren(...wallets.map((w,i)=>new Option(w.name,i)));
  clear(wallets.length?'':'Enable Slush or another Sui wallet, then choose Find wallets.');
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
  clear('Choose your account in the wallet app.');
  const current=generation, wallet=wallets[$('provider').selectedIndex];
  $('connect').disabled=true;
  try {
    await wallet.features['standard:connect'].connect();
    if (generation!==current) return;
    const matches=accounts(wallet).filter(a=>eligible.includes(a.address));
    if (!matches.length) return clear('No matching address shared. Select a listed payout wallet or the project admin account and reconnect.');
    connected=wallet;
    stop=wallet.features['standard:events']?.on?.('change',event=>{
      if (event.accounts) clear('Wallet changed. Reconnect to continue.');
    });
    const select=document.createElement('select');
    select.setAttribute('aria-label','Verified role to check');
    select.append(...matches.map(a=>new Option(roles[eligible.indexOf(a.address)] ?? 'Admin · view status',a.address)));
    const full=document.createElement('code');
    $('account').append(select,full);
    select.onchange=()=>{
      generation++;
      selected=matches[select.selectedIndex];
      full.textContent=selected.address;
      $('status').textContent='';
      $('sign').hidden=false;
      $('sign').disabled=false;
      $('sign').textContent=selected.address===projectAdmin?'Sign to view verification dates':'Sign proof of control';
      $('hint').textContent='Check the role and address before signing.';
      show();
    };
    select.onchange();
    $('connect').disabled=false;
  } catch { if (current===generation) clear('Connection cancelled or unavailable.'); }
};
$('sign').onclick=async()=>{
  const current=generation, account=selected, app=connected, wallet=account.address;
  const purpose=wallet===projectAdmin?'payoutStatus':'payoutProof';
  const valid=()=>current===generation && accounts(app).some(a=>a.address===wallet);
  $('sign').disabled=true;
  try {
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
      $('hint').textContent=data.records.length+' of 4 wallets have signed. Dates show the latest recorded proof.';
    } else if (data.wallet===wallet && data.verifiedAt) {
      show([{wallet,role_id:destinations.indexOf(wallet),verified_at:data.verifiedAt}]);
      $('hint').textContent='Only your proof is shown.';
    } else throw Error();
    $('status').textContent=purpose==='payoutStatus'?'Status refreshed.':'Proof recorded. No funds moved.';
  } catch { if (current===generation) $('status').textContent='Could not confirm verification. Check the selected account and try again.'; }
  finally { if (current===generation) $('sign').disabled=false; }
};
$('refresh').onclick=detect;
$('provider').onchange=()=>clear();
window.addEventListener('pagehide',()=>clear());
if (location.origin==='https://nftree.net' && window.top===window) {
  registry?.on('register',()=>{ if (!connected) detect(); });
  registry?.on('unregister',detect);
  detect();
}
else document.body.textContent='Open this page on NFTree.net.';
