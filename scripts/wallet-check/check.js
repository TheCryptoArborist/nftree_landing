import {getWallets} from '@wallet-standard/app';
import {Transaction} from '@mysten/sui/transactions';
import {verifyPersonalMessageSignature,verifyTransactionSignature} from '@mysten/sui/verify';
import {SIGNATURE_SCHEME_TO_FLAG} from '@mysten/sui/cryptography';
import {fromBase64,toBase64} from '@mysten/sui/utils';
const permitted=()=>window.top===window.self && location.origin==='https://nftree.net' && location.pathname==='/wallet-check/' && window.isSecureContext;
if (!permitted()){
 document.querySelector('main').textContent='Wallet check disabled outside the authorized NFTree.net page.';
}else{
const $=id=>document.getElementById(id), registry=getWallets();
const feature=(w,k)=>w.features[k]?.[k.split(':')[1]];
function find(){
 if(!permitted())return null;
 const matches=registry.get().filter(w=>/^Slush( Wallet)?$/i.test(w.name));
 const w=matches[0];
 return matches.length===1&&w.chains.includes('sui:mainnet')&&['standard:connect','sui:signTransaction','sui:signPersonalMessage'].every(k=>typeof feature(w,k)==='function')?w:null;
}
let wallet,account,address,verified=false,request=null,unsubscribe;
const locked='Locked until Step 2 succeeds';
const timeout='No response within 60 seconds. Dismiss any pending Slush prompt before retrying.';
const stopped='Stopped waiting. Dismiss any pending Slush prompt before retrying.';
const changed='Wallet changed. Reconnect the empty test account.';
function active(){
 return wallet && wallet===find() && wallet.accounts.length===1 && wallet.accounts[0].address===address &&
 account.address===address && wallet.accounts[0].chains.includes('sui:mainnet');
}
function render(){
 const connected=!!active(),busy=!!request;
 $('connect').disabled=busy||!find()||connected;
 $('empty').disabled=busy||!connected;
 $('personal').disabled=busy||!connected||!$('empty').checked||verified;
 $('test').disabled=busy||!connected||!$('empty').checked||!verified;
 $('pending').hidden=!busy;
 if(busy)request.out.after($('pending'));
}
function invalidate(){
 if(request)clearTimeout(request.timer);
 request=null;
}
function reset(reason){
 invalidate();
 if(unsubscribe)unsubscribe();
 unsubscribe=null;
 account=wallet=address=null;verified=false;$('empty').checked=false;
 $('state').textContent=reason||(find()?'Ready to connect':'One compatible Slush wallet required');
 $('msg').textContent='Confirm your empty account in Step 1';
 $('tx').textContent=locked;
 render();
}
function stop(reason){
 if(!request)return;
 const {out}=request;
 if(wallet&&!active()){reset(changed);return}
 invalidate();
 out.textContent=reason;
 render();
}
// Each asynchronous continuation checks the original request before using its result.
// We can stop waiting locally but cannot close Slush's own prompt.
function begin(out){
 const job={out,deadline:Date.now()+60000};
 request=job;
 job.timer=setTimeout(()=>{if(request===job)stop(timeout)},60000);
 out.textContent='Waiting for Slush. Check the wallet prompt.';
 render();
 return job;
}
function current(job){
 if(request!==job)return false;
 if(Date.now()>=job.deadline){stop(timeout);return false}
 if(wallet&&(!active()||!$('empty').checked)){reset(changed);return false}
 return true;
}
function finish(job){
 if(request===job){invalidate();render()}
}
$('stop').onclick=()=>stop(stopped);
window.addEventListener('pagehide',()=>reset());
function refresh(){
 if(wallet&&!active())reset(changed);
 else if(!wallet&&!request)reset();
 else render();
}
registry.on('register',refresh);registry.on('unregister',refresh);reset();
$('connect').onclick=async()=>{
 const w=find();
 if(request||wallet||!w)return;
 const job=begin($('state'));
 try{
  const {accounts}=await w.features['standard:connect'].connect();
  if(!current(job))return;
  if(accounts.length!==1)throw Error();
  wallet=w;account=accounts[0];address=account.address;
  if(!active()||!/^0x[a-f0-9]{64}$/i.test(address))throw Error();
  unsubscribe=w.features['standard:events']?.on?.('change',refresh);
  $('state').textContent='Connected '+address.slice(0,8)+'…'+address.slice(-6);
 }catch{if(request===job)reset('Connect only one Sui mainnet test account.')}
 finally{finish(job)}
};
$('empty').onchange=()=>{
 verified=false;$('msg').textContent=$('empty').checked?'Ready. Select Check message signature.':'Confirm your empty account in Step 1';
 $('tx').textContent=locked;render();
};
async function check(personal){
 if(request||!$('empty').checked||verified===personal)return;
 if(!active()){reset(changed);return}
 const out=$(personal?'msg':'tx'),sender=address,job=begin(out);
 let failure='Slush cancelled or declined the request, or could not complete it. Nothing submitted.';
 try{
  let bytes,result;
  if(personal){
   bytes=new TextEncoder().encode($('text').textContent);
   result=await wallet.features['sui:signPersonalMessage'].signPersonalMessage({account,message:bytes.slice()});
  }else{
   const tx=new Transaction();
   tx.setSender(sender);tx.setGasOwner(sender);tx.setGasPrice(1);tx.setGasBudget(1);
   tx.setExpiration({Epoch:1});
   tx.setGasPayment([{objectId:'0x0',version:1,digest:'1'.repeat(32)}]);
   bytes=await tx.build();
   if(!current(job))return;
   const data=tx.getData();
   if(data.commands.length||Number(data.expiration.Epoch)!==1||BigInt(data.gasData.payment[0].objectId)!==0n)throw Error();
   result=await wallet.features['sui:signTransaction'].signTransaction({account,transaction:tx,chain:'sui:mainnet'});
  }
  if(!current(job))return;
  failure='Slush returned incomplete or different data. Nothing submitted.';
  if(!result?.signature||result.bytes!==toBase64(bytes))throw Error();
  if(fromBase64(result.signature)[0]===SIGNATURE_SCHEME_TO_FLAG.ZkLogin){
   out.textContent='This offline check cannot verify a zkLogin signature. Nothing submitted.';
   return;
  }
  failure='Signature could not be verified for this account. Nothing submitted.';
  out.textContent='Checking signature locally…';
  const verify=personal?verifyPersonalMessageSignature:verifyTransactionSignature;
  await verify(bytes,result.signature,{address:sender});
  if(!current(job))return;
  if(personal){
   verified=true;out.textContent='Message signature verified locally';
   $('tx').textContent='Optional check ready';
  }else out.textContent='Transaction signature verified locally. Nothing submitted.';
 }catch{
  if(current(job))out.textContent=failure;
 }finally{finish(job)}
}
$('personal').onclick=()=>check(true);
$('test').onclick=()=>check(false);
}
