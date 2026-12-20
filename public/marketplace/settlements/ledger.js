import {projectAdmin,roles} from '../payout-proof.js';
import {accounts,providers} from '../admin/session.js';
import {destinations,payouts,poolPrice} from '../allocation.js';
import {readPool} from '../pool-read.js';
import {validWallet} from '../protocol.js?v=5';

import {adminOrigin,readReport} from '../admin-report.js';
import {manualReview} from './manual-review.js';
import {report} from './distributions.js';
const isolated=location.origin===adminOrigin;
if(window.top!==window || (!isolated && location.origin!=='https://nftree.net'))throw Error('Open directly on NFTree.net');
const $=id=>document.getElementById(id);
const registry=window.NFTreeAdminRegistry;
const allowed=[projectAdmin,destinations[1]];
const short=s=>s.slice(0,8)+'…'+s.slice(-6);
const text=(tag,value)=>Object.assign(document.createElement(tag),{textContent:value});
const money=n=>String(Number(n)/1e9)+' SUI';
const labels={pending:'Pending',paid:'Paid',hold:'On hold'};
const names=[roles[0],'Tree Fund reserve','Referral · 4%',roles[2],roles[3]];
let wallets=[],wallet,stop,timer,revision=0,data,filtered=[],page=0;
function status(s){$('status').textContent=s}
function details(row){
 const box=$('details'),recipient=row?.recipient??null;
 box.replaceChildren(text('small',row?labels[row.status].toUpperCase():'25 SUI EXAMPLE'),
  text('h2',row?'NFTree #'+row.serial:'Distribution guide'));
 const legs=payouts(poolPrice,recipient);
 for(const leg of legs){
  const line=text('div','');line.className='amount';
  line.append(text('span',names[leg.leg]),text('b',money(leg.amount)));box.append(line);
 }
 if(!row){
  box.append(text('p','Direct sale shown. With a verified referral, 1 SUI goes to the referrer and each developer receives 1.375 SUI.'));
 }else{
  box.append(text('p',recipient?'Referred purchase':'Direct purchase'),text('p',new Date(row.time).toLocaleString()));
  const fields=[['Buyer',row.buyer],['Pool',row.pool],['Original NFT',row.item],['Purchase digest',row.digest],['Tree Fund coin',row.coin],
    ...legs.map(l=>[names[l.leg],l.address])];
  if(row.payment)fields.push(['Settlement digest',row.payment],['Settlement date',new Date(row.settled).toLocaleString()]);
  const full=text('details','');full.append(text('summary','Addresses & receipts'));
  for(const [k,v] of fields)full.append(text('b',k),text('code',v));
  box.append(full);
 }
 box.append(text('p',row?.status==='hold'?'Records disagree. Reconcile the receipt before any payout.':
  'The fund retains 1.25 SUI. Pending amounts are projections until settlement is verified.'));
}
function clear(){
 $('adminTools').hidden=true;
 $('manualReview')?.remove();
 document.querySelector('.distributions')?.remove();
 revision++;clearTimeout(timer);data=null;filtered=[];page=0;
 $('search').value='';$('filter').value='';if($('channel')){$('channel').value='';$('channel').disabled=true;}
 for(const id of ['pending','paid','holds','owed'])$(id).textContent='—';
 for(const id of ['search','filter','export'])$(id).disabled=true;
 $('count').textContent='Verify your account to check the private ledger.';
 $('list').replaceChildren();$('pager').hidden=true;details();
}
let target=projectAdmin,ready=false,connecting=false;
// A connect response or account event can precede the wallet.accounts update.
// Never persist a wallet account across sessions or fall back after revocation.
let selectedAccount=null,observed=null;
const accountKey=w=>accounts(w).map(a=>a.address).sort().join(',');
const match=w=>accounts(w).find(a=>a.address===target);
const roleLabel=address=>(address===projectAdmin?'Admin':'Tree Fund')+' · '+short(address);
function controls(){
 for(const [i,id] of ['chooseAdmin','chooseFund'].entries()){
  const address=allowed[i],selected=address===target;
  $(id).textContent=(selected&&ready?'Connected · ':selected&&wallet&&!connecting?'Retry · ':'')+roleLabel(address);
  $(id).setAttribute('aria-pressed',String(selected));
  $(id).disabled=!wallets.length||(selected&&(connecting||ready));
 }
}
function lock(){
 clear();stop?.();stop=null;wallet=null;
 selectedAccount=observed=null;
 ready=connecting=false;
 $('verify').disabled=true;$('lock').hidden=true;controls();
 status('Locked. Choose an account to reconnect.');
}
function find(){
 if(wallet)return;
 const selected=wallets[$('provider').selectedIndex];
 wallets=providers(registry);
 $('provider').replaceChildren(...wallets.map((w,i)=>new Option(w.name,String(i))));
 if(wallets.includes(selected))$('provider').selectedIndex=wallets.indexOf(selected);
 controls();
 status(wallets.length?(isolated?'Choose Admin or Tree Fund. Your homepage wallet stays separate.':'Choose Admin or Tree Fund above. Keep your homepage account shared in your wallet.'):'No compatible wallet found. Open your Sui wallet and refresh.');
}
function currentAccount(){
 if(!wallet||connecting)return null;
 return accountKey(wallet)===observed?selectedAccount:match(wallet);
}
function shared(list=wallet.accounts){
 clear();
 observed=accountKey(wallet);
 const reported={accounts:list};
 selectedAccount=match(reported);
 ready=!!selectedAccount;
 $('verify').disabled=!ready;
 controls();
 if(ready)return status(roleLabel(target)+' connected. Choose Verify & view to sign a free personal message.');
 const shown=accounts(reported).map(a=>short(a.address));
 const info=shown.length?'Shared on Sui mainnet: '+shown.slice(0,3).join(', ')+'. ':'No Sui mainnet account shared. ';
 if(isolated)return status(info+'Share '+roleLabel(target)+' with admin.nftree.net only, then retry.');
 status(info+'Waiting for '+roleLabel(target)+'. In '+wallet.name+', allow this account for NFTree.net alongside your homepage account, then select Retry.');
}
function draw(){
 const q=$('search').value.trim().toLowerCase().replace(/^#/,'');
 filtered=data.records.filter(r=>(!$('channel')?.value||$('channel').value===(r.recipient?'referred':'direct'))&&(!$('filter').value||r.status===$('filter').value)&&
  [r.serial,r.digest,r.payment,r.buyer,r.recipient,r.pool,r.item,r.coin].some(s=>s?.toLowerCase().includes(q)));
 const pages=Math.ceil(filtered.length/10);
 $('pager').hidden=pages<=1;$('back').disabled=!page;$('next').disabled=page+1>=pages;
 $('page').textContent=(page+1)+' / '+pages;
 $('count').textContent=filtered.length+' matching receipts · Totals above cover the full ledger.';
 $('export').disabled=!filtered.length;
 const list=$('list');list.replaceChildren();details();
 for(const r of filtered.slice(page*10,page*10+10)){
  const button=text('button','');button.dataset.state=r.status;button.setAttribute('aria-pressed','false');
  button.append(text('span','NFTree #'+r.serial+' · '+(r.recipient?'Referred':'Direct')),text('b',labels[r.status]));
  button.onclick=()=>{
   for(const b of list.children)b.setAttribute('aria-pressed',String(b===button));
   details(r);$('details').focus();
  };
  list.append(button);
 }
}
function render(result){
 if(result.available===false){
  $('count').textContent='Ledger not connected. No live sales or payouts loaded.';
  status('Wallet verified. Settlement tracking is pending activation.');return;
 }
 if(result.available!==true||!Array.isArray(result.records))throw Error();
 const ids=new Set();
 for(const r of result.records){
  if(!Object.hasOwn(labels,r.status)||!validWallet(r.buyer)||!validWallet(r.item)||ids.has(r.item)||
   !/^\d+$/.test(r.serial)||!r.digest||r.recipient===r.buyer||r.recipient===destinations[1]||
   (r.status==='paid'&&(!r.payment||!r.settled))||(r.status==='pending'&&(r.payment||r.settled)))throw Error();
  ids.add(r.item);
  const legs=payouts(poolPrice,r.recipient);
  const actual=[r.reserve,...r.payments];
  if(actual.length!==legs.length||legs.some(l=>!actual.some(a=>a.address===l.address&&a.amount===l.amount&&a.leg===l.leg)))throw Error();
 }
 if(isolated){
  const panel=manualReview(result);
  $('totals').after(panel,report(result.records));$('channel').disabled=false;
 }
 data=result;
 const total=(state,ref=false)=>data.records.filter(r=>r.status===state&&(!ref||r.recipient)).length;
 $('pending').textContent=total('pending');$('holds').textContent=total('hold');
 $('owed').textContent=total('pending',true)+' SUI';$('paid').textContent=total('paid',true)+' SUI';
 $('search').disabled=$('filter').disabled=false;
 status('Read-only · '+new Date(result.asOf).toLocaleString()+' · Locks in 10 minutes. Verify again to refresh.');
 draw();
}
async function connect(address){
 target=address;
 lock();
 const w=wallets[$('provider').selectedIndex],attempt=revision;
 if(!w)return find();
 wallet=w;connecting=true;controls();$('lock').hidden=false;
 try{
  status('Checking '+roleLabel(target)+' in '+w.name+'. Approve account access if prompted.');
  let latest;
  stop=w.features['standard:events']?.on('change',e=>{
   if(wallet!==w||!Array.isArray(e.accounts))return;
   if(connecting)latest=e.accounts;
   else shared(e.accounts);
  });
  const result=match(w)?null:await w.features['standard:connect'].connect({silent:false});
  if(wallet!==w||revision!==attempt)return;
  connecting=false;
  shared(latest??result?.accounts??w.accounts);
 }catch{if(wallet===w&&revision===attempt){lock();status('Unable to connect. Unlock your wallet and choose '+roleLabel(target)+' again.')}}
}
$('chooseAdmin').onclick=()=>connect(projectAdmin);
$('chooseFund').onclick=()=>connect(destinations[1]);
$('verify').onclick=async()=>{
 clear();const v=revision,w=wallet,a=currentAccount();
 if(!ready||!a||!allowed.includes(a.address))return lock();
 const current=()=>revision===v&&wallet===w&&currentAccount()?.address===a.address;
 $('verify').disabled=true;status('Check the read-only message in your wallet.');
 try{
  const result=await (isolated?readReport:readPool)(a.address,'poolLedger',message=>w.features['sui:signPersonalMessage'].signPersonalMessage({
   account:a,message:new TextEncoder().encode(message)}),current);
  if(!current())return;
  render(result);
  $('adminTools').hidden=a.address!==projectAdmin;
  timer=setTimeout(lock,600000);
 }catch{if(v===revision){clear();$('verify').disabled=false;status('Unable to verify receipts. Recheck the account and try again.')}}
 finally{if(current())$('verify').disabled=false}
};
$('lock').onclick=lock;
$('provider').onchange=lock;
for(const id of ['filter','search'])$(id).oninput=()=>{if(data){page=0;draw()}};
$('back').onclick=()=>{page--;draw()};
$('next').onclick=()=>{page++;draw()};
$('export').onclick=()=>{
 if(!data||!filtered.length)return;
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([JSON.stringify({...data,unresolved:undefined,records:filtered},null,2)],{type:'application/json'}));
 a.download='NFTree-pool-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
window.addEventListener('pagehide',lock);
setInterval(()=>{
 if(wallet&&!connecting&&accountKey(wallet)!==observed){
  const next=match(wallet);
  if(ready&&next){selectedAccount=next;observed=accountKey(wallet)}
  else shared();
 }
},1000);
if(isolated){
 const channel=document.createElement('select');channel.id='channel';channel.disabled=true;channel.setAttribute('aria-label','Purchase type');
 channel.add(new Option('All purchases',''));channel.add(new Option('Referred · 4%','referred'));channel.add(new Option('Direct','direct'));
 channel.oninput=$('filter').oninput;$('filter').after(channel);
}
clear();find();registry.on('register',find);registry.on('unregister',()=>{lock();find()});
