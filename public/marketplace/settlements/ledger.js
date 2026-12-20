import {projectAdmin,roles} from '../payout-proof.js';
import {accounts,providers} from '../admin/session.js';
import {destinations,payouts,poolPrice} from '../allocation.js';
import {readPool} from '../pool-read.js';
import {validWallet} from '../protocol.js?v=5';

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
 revision++;clearTimeout(timer);data=null;filtered=[];page=0;
 $('search').value='';$('filter').value='';
 for(const id of ['pending','paid','holds','owed'])$(id).textContent='—';
 for(const id of ['search','filter','export'])$(id).disabled=true;
 $('count').textContent='Verify your account to check the private ledger.';
 $('list').replaceChildren();$('pager').hidden=true;details();
}
let requested=null;
const roleLabel=address=>(address===projectAdmin?'Admin':'Tree Fund')+' · '+short(address);
function chooser(open){
 $('chooser').hidden=!open;
 $('switchWallet').setAttribute('aria-expanded',String(open));
 $('switchWallet').disabled=open||!wallets.length;
 $('connect').disabled=open||!wallets.length;
 if(!open)return;
 const list=eligible(wallets[$('provider').selectedIndex]);
 for(const [i,id] of ['chooseAdmin','chooseFund'].entries()){
  const address=allowed[i];
  $(id).textContent=(list.some(a=>a.address===address)?'Use ':'Request ')+roleLabel(address);
 }
}
function lock(){
 clear();stop?.();stop=null;wallet=null;
 requested=null;chooser(false);
 $('connect').textContent='Connect wallet';
 $('account').replaceChildren();$('account').disabled=true;$('verify').disabled=true;
 $('lock').hidden=true;$('connect').disabled=!wallets.length;status('Locked. Reconnect to view receipts.');
}
function find(){
 if(wallet)return;
 const selected=wallets[$('provider').selectedIndex];
 wallets=providers(registry);
 $('provider').replaceChildren(...wallets.map((w,i)=>new Option(w.name,String(i))));
 if(wallets.includes(selected))$('provider').selectedIndex=wallets.indexOf(selected);
 chooser(false);
 status(wallets.length?'Connect independently of your homepage wallet. Verification uses a free personal message.':'No compatible wallet found. Open your Sui wallet and refresh.');
}
const eligible=w=>accounts(w).filter(a=>allowed.includes(a.address));
function shared(){
 clear();
 const list=eligible(wallet);
 if(requested&&!list.some(a=>a.address===requested)){
  chooser(true);
  status('Still waiting for '+roleLabel(requested)+'. If no prompt opens, open '+wallet.name+
   ' and allow this account in the connected apps settings for NFTree.net. Keep the homepage account shared. This page checks automatically.');
  return;
 }
 const target=requested||$('account').value;
 requested=null;chooser(false);
 $('connect').disabled=false;
 $('connect').textContent=list.length?'Reconnect':'Retry connection';
 $('account').replaceChildren(...list.map(a=>new Option(roleLabel(a.address),a.address)));
 if(list.some(a=>a.address===target))$('account').value=target;
 $('account').disabled=!list.length;$('verify').disabled=!list.length;
 if(list.length)return status('Choose Verify & view to sign a free personal message. No gas is required.');
 $('account').add(new Option('No eligible account shared',''));
 const shown=accounts(wallet).map(a=>short(a.address));
 const reason=shown.length?'Shared Sui accounts include '+shown.slice(0,3).join(', ')+'.':'No Sui mainnet account shared.';
 status(reason+' Select Switch Wallet to choose Admin or Tree Fund. Your homepage login can stay open.');
}
function draw(){
 const q=$('search').value.trim().toLowerCase().replace(/^#/,'');
 filtered=data.records.filter(r=>(!$('filter').value||r.status===$('filter').value)&&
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
 data=result;
 const total=(state,ref=false)=>data.records.filter(r=>r.status===state&&(!ref||r.recipient)).length;
 $('pending').textContent=total('pending');$('holds').textContent=total('hold');
 $('owed').textContent=total('pending',true)+' SUI';$('paid').textContent=total('paid',true)+' SUI';
 $('search').disabled=$('filter').disabled=false;
 status('Read-only · '+new Date(result.asOf).toLocaleString()+' · Locks in 10 minutes. Verify again to refresh.');
 draw();
}
async function connect(target=null){
 lock();
 const w=wallets[$('provider').selectedIndex],attempt=revision;
 if(!w)return find();
 wallet=w;requested=target;
 try{
  $('connect').disabled=$('switchWallet').disabled=true;$('lock').hidden=false;
  status('Checking '+w.name+'. Approve account access if prompted.');
  if(!eligible(w).some(a=>!target||a.address===target))await w.features['standard:connect'].connect({silent:false});
  if(wallet!==w||revision!==attempt)return;
  stop=w.features['standard:events']?.on('change',e=>{if(e.accounts&&wallet===w)shared()});
  $('lock').hidden=false;shared();
 }catch{if(wallet===w&&revision===attempt){lock();status('Unable to connect. Unlock your wallet and try again.')}}
}
$('connect').onclick=()=>connect();
$('switchWallet').onclick=()=>{
 lock();chooser(true);
 status('Use a shared account or request access in your wallet. No signature is needed to switch.');
 $('chooseAdmin').focus();
};
$('chooseAdmin').onclick=()=>connect(projectAdmin);
$('chooseFund').onclick=()=>connect(destinations[1]);
$('cancelSwitch').onclick=()=>{lock();$('switchWallet').focus()};
$('verify').onclick=async()=>{
 clear();const v=revision,w=wallet,a=accounts(w).find(x=>x.address===$('account').value);
 if(!a||!allowed.includes(a.address))return lock();
 const current=()=>revision===v&&wallet===w&&accounts(w).some(x=>x.address===a.address);
 $('verify').disabled=true;status('Check the read-only message in your wallet.');
 try{
  const result=await readPool(a.address,'poolLedger',message=>w.features['sui:signPersonalMessage'].signPersonalMessage({
   account:a,message:new TextEncoder().encode(message)}),current);
  if(!current())return;
  render(result);timer=setTimeout(lock,600000);
 }catch{if(v===revision){clear();$('verify').disabled=false;status('Unable to verify receipts. Recheck the account and try again.')}}
 finally{if(current())$('verify').disabled=false}
};
$('lock').onclick=lock;
$('provider').onchange=lock;
$('account').onchange=()=>{clear();$('verify').disabled=false;status('Account changed. Verify again.')};
for(const id of ['filter','search'])$(id).oninput=()=>{if(data){page=0;draw()}};
$('back').onclick=()=>{page--;draw()};
$('next').onclick=()=>{page++;draw()};
$('export').onclick=()=>{
 if(!data||!filtered.length)return;
 const a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob([JSON.stringify({...data,records:filtered},null,2)],{type:'application/json'}));
 a.download='NFTree-pool-review.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
window.addEventListener('pagehide',lock);
setInterval(()=>{
 if(!wallet)return;
 const list=eligible(wallet);
 if(requested){
  if(!$('chooser').hidden&&list.some(a=>a.address===requested))shared();
  return;
 }
 if($('connect').disabled)return;
 const options=$('account').options;
 if(list.length ? list.length!==options.length||list.some((a,i)=>a.address!==options[i].value) : $('account').value)shared();
},1000);
clear();find();registry.on('register',find);registry.on('unregister',()=>{lock();find()});
