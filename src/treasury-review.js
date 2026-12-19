const query=`{chainIdentifier checkpoint{sequenceNumber timestamp} epoch{epochId referenceGasPrice}
cap:object(address:"CAP"){version digest owner{...on AddressOwner{address{address}}} asMoveObject{contents{json}}}
config:object(address:"0x30addc978abe37f31d55cc60a395f30fd6cfdcbfb3cd4e319d2920b0e780a9bf"){version asMoveObject{contents{type{repr} json}}}
fields:address(address:"0x30addc978abe37f31d55cc60a395f30fd6cfdcbfb3cd4e319d2920b0e780a9bf"){dynamicFields(first:20){nodes{name{type{repr} json}} pageInfo{hasNextPage}}}
qa:object(address:"0xb380a69e611ad7636f2b7993fab6656c272c0802fd7a6ec35448a58956a0c38f"){address asMoveObject{contents{type{repr} json}}}
qb:object(address:"0x03e77c44e4ef2a6203a0d84378a4a8faf3acfb82ddfef84cd5e0bb243ff5abe1"){address asMoveObject{contents{type{repr} json}}}}`;
const pkg="0x4a77289a2cd3d54c18f16a17cc7fe7b8890322e60e566df8683391d5a479f7ec";
const cap="0xe94d5b1b468dd1e843181edd055b2b24f5b67afcff184820acc9aa86a82fa604";
const admin="0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4";
const config="0x30addc978abe37f31d55cc60a395f30fd6cfdcbfb3cd4e319d2920b0e780a9bf";
const expected={"id": "0x30addc978abe37f31d55cc60a395f30fd6cfdcbfb3cd4e319d2920b0e780a9bf", "admin": "0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4", "treasury": "0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4", "entry_fee": "3000000000", "winner_payout": "5000000000", "treasury_share": "1000000000", "paused": false, "whitelisted_collections": ["f6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT"]};
const chain="4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S";
import {Transaction} from '@mysten/sui/transactions';
import {SuiGraphQLClient} from '@mysten/sui/graphql';
import {toBase64} from '@mysten/sui/utils';
import {getWallets} from '@mysten/wallet-standard';

const recipient='0x6f1020c2fd6c91129f7cb5e0d651295e87f7245f96b7d090715c89b38197e77f';
const url='https://graphql.mainnet.sui.io/graphql';
const budget=5000000;
const $=id=>document.getElementById(id);
const next=$('next'), accept=$('accept'), clear=$('clear');
const message=text=>$('status').textContent=text;
const requireOK=(v,text='The chain data failed verification. Stop and request a fresh review.')=>{if(!v)throw Error(text)};
requireOK(location.origin==='https://nftree.net' && location.pathname==='/battle/treasury/' &&
 window===window.top && !location.search && !location.hash && isSecureContext);
for(const [key,value] of Object.entries({recipient,admin,pkg,config}))$(key).textContent=value;
const client=new SuiGraphQLClient({network:'mainnet',url});
const registry=getWallets();
const key='garden-treasury-v16-pending';
let wallet, candidate, signing=false, locked=false, step=0;
function account(){
 const a=wallet.accounts.find(a=>a.address===admin && a.chains.includes('sui:mainnet'));
 requireOK(a,'Select the listed admin account in Slush, allow access and reconnect.');
 return a;
}
async function read(confirm=false){
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
  body:JSON.stringify({query:query.replace('CAP',cap)}),cache:'no-store',signal:AbortSignal.timeout(12000)});
 requireOK(response.ok);
 const {data:d,errors}=await response.json();
 requireOK(!errors && d?.chainIdentifier===chain && Math.abs(Date.now()-Date.parse(d.checkpoint.timestamp))<90000);
 const c=d.config.asMoveObject.contents.json;
 if(c.treasury===recipient){
  locked=true;
  if(confirm){
   requireOK(Object.entries(expected).every(([k,v])=>k==='treasury'||JSON.stringify(c[k])===JSON.stringify(v)));
   message('New treasury verified on Sui. Do not resubmit.');
   return d;
  }
  throw Error('The requested treasury is already set. Do not sign again.');
 }
 requireOK(!confirm, "Treasury change not yet verified. Check the digest before retrying.");
 const u=d.cap.asMoveObject.contents.json;
 requireOK(u.id===cap && u.package===pkg && u.policy===0 && u.version==='16' &&
  d.cap.owner.address.address===admin && Object.entries(expected).every(([k,v])=>JSON.stringify(c[k])===JSON.stringify(v)));
 for(const [i,q] of [d.qa,d.qb].entries()){
  const row=q.asMoveObject.contents.json;
  requireOK(row.id===q.address && row.target_growth===String([50,75][i]) && row.bank==='0' && row.waiting===null,
    'A queue is occupied or could not be verified. Wait for the players to finish or cancel.');
 }
 return d;
}
async function simulate(bytes){
 const result=await client.simulateTransaction({transaction:bytes,checksEnabled:true,doGasSelection:true,
  include:{effects:true,events:true}});
 const r=result.Transaction;
 requireOK(r?.status.success && r.events.length===1,'Simulation failed. No approval requested. Check the admin gas balance and try again.');
 const event=r.events[0],changes=r.effects.changedObjects;
 requireOK(event.eventType==='0x656ac984c39b952b40ccaaad4c26a3e074c4c99f56e2bac0862b811557de448b::config::TreasuryUpdated' &&
  event.sender===admin && event.json.old_treasury===admin && event.json.new_treasury===recipient &&
  changes.length===2 && changes.some(x=>x.objectId===config && x.outputState==='ObjectWrite' && x.outputOwner.$kind==='Shared') &&
  changes.some(x=>x.outputState==='AccumulatorWriteV1'));
 const g=r.effects.gasUsed;
 const gas=Number(g.computationCost)+Number(g.storageCost)-Number(g.storageRebate);
 requireOK(Number.isSafeInteger(gas) && gas>=0 && gas<=budget);
 return gas;
}
async function review(){
 const d=await read();
 const tx=new Transaction();
 tx.setSender(admin);
 tx.setGasBudget(budget);
 tx.setGasPrice(d.epoch.referenceGasPrice);
 tx.setGasPayment([]);
 const epoch=BigInt(d.epoch.epochId);
 tx.setExpiration({ValidDuring:{minEpoch:String(epoch),maxEpoch:String(epoch+1n),minTimestamp:null,maxTimestamp:null,
  chain,nonce:crypto.getRandomValues(new Uint32Array(1))[0]}});
 tx.moveCall({target:pkg+'::config::set_treasury',arguments:[tx.object(config),tx.pure.address(recipient)]});
 const bytes=await tx.build({client});
 const gas=await simulate(bytes);
 const digest=await tx.getDigest();
 return {bytes,gas,digest,version:d.config.version,created:Date.now()};
}
function reset(){
 candidate=null;accept.checked=false;$('consent').hidden=true;clear.hidden=true;
 $('estimate').textContent='';$('digest').textContent='Available after review';
 step=0;next.textContent='Connect Slush';
}
async function recheck(){
 const d=await read();
 requireOK(d.config.version===candidate.version && await simulate(candidate.bytes)===candidate.gas &&
  Date.now()-candidate.created<120000,'The review expired or changed. Start a new review.');
 requireOK(accept.checked && !localStorage.getItem(key),'Check for an earlier submission before retrying.');
 return account();
}
async function advance(){
 if(step===0){
  const matches=registry.get().filter(w=>/^Slush( Wallet)?$/i.test(w.name) && w.features['sui:signTransaction']);
  requireOK(matches.length===1,'Open this page in a browser with one unlocked Slush wallet and transaction signing support.');
  wallet=matches[0];
  await wallet.features['standard:connect'].connect();
  account();step=1;next.textContent='Review treasury update';clear.hidden=false;
  message('Admin connected. Review runs a simulation without signing.');
 }else if(step===1){
  account();candidate=await review();account();
  $('digest').textContent=candidate.digest;
  $('estimate').textContent='Estimated gas '+(candidate.gas/1e9).toFixed(9)+' SUI · Maximum 0.005 SUI';
  $('consent').hidden=false;step=2;next.textContent='Sign in Slush';
  message('Both monitored queues are empty. Check the recipient and gas. This review expires in two minutes.');
 }else if(step===2){
  const a=await recheck();
  const signed=await wallet.features['sui:signTransaction'].signTransaction({
   account:a,chain:'sui:mainnet',transaction:Transaction.from(candidate.bytes)});
  account();
  requireOK(signed.bytes===toBase64(candidate.bytes) && signed.signature,'Wallet response did not match. Nothing was submitted.');
  candidate.signature=signed.signature;
  step=3;accept.disabled=true;next.textContent='Submit signed update';
  message('Signed only. Submit once to change the shared treasury and pay network gas, or discard.');
 }else{
  await recheck();
  localStorage.setItem(key,candidate.digest);
  locked=true;
  $('receipt').textContent='Transaction digest '+candidate.digest;
  const result=await client.executeTransaction({transaction:candidate.bytes,signatures:[candidate.signature]});
  requireOK(result.Transaction?.status.success && result.Transaction.digest===candidate.digest);
  await client.waitForTransaction({digest:candidate.digest,timeout:25000});
  message('Transaction confirmed. Checking the treasury…');
  await read(true);

 }
}
function buttons(){
 next.disabled=locked || signing || (step>=2 && !accept.checked);
 clear.disabled=signing || locked;
 if(locked){next.hidden=true;clear.hidden=true;$('consent').hidden=true;candidate=null;}
}
accept.onchange=buttons;
clear.onclick=()=>{accept.disabled=false;reset();buttons();message('Discarded. No submission from this page.');};
next.onclick=async()=>{
 if(next.disabled || signing || locked)return;
 signing=true;buttons();message('Checking…');
 try{await advance()}catch(e){
  const pending=localStorage.getItem(key);
  if(locked && pending){
   $('receipt').textContent='Transaction digest '+pending;
   message('Submission status uncertain. Check the digest before taking further action.');
  }else{
   accept.disabled=false;reset();message(e.message||'Stopped. No submission.');
  }
 }finally{signing=false;buttons()}
};
const prior=localStorage.getItem(key);
if(prior){
 locked=true;buttons();$('receipt').textContent='Previous submission '+prior;
 message('Check the previous submission before proceeding.');
 read(true).catch(e=>message(e.message));
}else{message('Connect your admin account. No transaction is requested on connection.');buttons()}
