import {getWallets} from '@wallet-standard/app';
import {Transaction} from '@mysten/sui/transactions';
import {verifyPersonalMessageSignature,verifyTransactionSignature} from '@mysten/sui/verify';
import {toBase64} from '@mysten/sui/utils';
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
let wallet,account,address,busy=false,verified=false;
function active(){
 return wallet && wallet===find() && wallet.accounts.length===1 && wallet.accounts[0].address===address &&
 account.address===address && wallet.accounts[0].chains.includes('sui:mainnet');
}
function render(){
 const connected=!!active();
 $('connect').disabled=busy||!find()||connected;
 $('empty').disabled=busy||!connected;
 $('personal').disabled=busy||!connected||!$('empty').checked||verified;
 $('test').disabled=busy||!connected||!$('empty').checked||!verified;
}
function reset(){
 account=wallet=address=null;verified=false;$('empty').checked=false;
 $('state').textContent=find()?'Ready to connect':'One compatible Slush wallet required';
 $('msg').textContent='Waiting for account confirmation';
 $('tx').textContent='Waiting for message verification';render();
}
registry.on('register',reset);registry.on('unregister',reset);reset();
$('connect').onclick=async()=>{
 if(busy||!find())return;
 busy=true;render();
 try{
  const w=find(),{accounts}=await w.features['standard:connect'].connect();
  if(accounts.length!==1)throw Error();
  wallet=w;account=accounts[0];address=account.address;
  if(!active()||!/^0x[a-f0-9]{64}$/i.test(address))throw Error();
  $('state').textContent='Connected '+address.slice(0,8)+'…'+address.slice(-6);
 }catch{reset();$('state').textContent='Connect only one Sui mainnet test account.'}
 finally{busy=false;render()}
};
$('empty').onchange=()=>{
 verified=false;$('msg').textContent=$('empty').checked?'Ready':'Waiting for account confirmation';
 $('tx').textContent='Waiting for message verification';render();
};
async function check(personal){
 if(busy||!$('empty').checked||verified===personal)return;
 if(!active()){reset();return}
 const out=$(personal?'msg':'tx'),sender=address;
 busy=true;render();out.textContent='Check the prompt in Slush';
 const assertActive=()=>{if(!active()||address!==sender||!$('empty').checked)throw Error()};
 try{
  if(personal){
   const message=new TextEncoder().encode($('text').textContent);
   const result=await wallet.features['sui:signPersonalMessage'].signPersonalMessage({account,message:message.slice()});
   assertActive();
   if(result.bytes!==toBase64(message))throw Error();
   await verifyPersonalMessageSignature(message,result.signature,{address:sender});
   assertActive();verified=true;out.textContent='Message signature verified locally';
   $('tx').textContent='Optional check ready';
  }else{
   const tx=new Transaction();
   tx.setSender(sender);tx.setGasOwner(sender);tx.setGasPrice(1);tx.setGasBudget(1);
   tx.setExpiration({Epoch:1});
   tx.setGasPayment([{objectId:'0x0',version:1,digest:'1'.repeat(32)}]);
   const bytes=await tx.build(),data=tx.getData();
   if(data.commands.length||Number(data.expiration.Epoch)!==1||BigInt(data.gasData.payment[0].objectId)!==0n)throw Error();
   assertActive();
   const result=await wallet.features['sui:signTransaction'].signTransaction({account,transaction:tx,chain:'sui:mainnet'});
   if(result.bytes!==toBase64(bytes))throw Error();
   await verifyTransactionSignature(bytes,result.signature,{address:sender});
   assertActive();out.textContent='Transaction signature verified locally. Nothing submitted.';
  }
 }catch{
  if(!active())reset();
  out.textContent='Inconclusive. Nothing submitted.';
 }finally{busy=false;render()}
}
$('personal').onclick=()=>check(true);
$('test').onclick=()=>check(false);

}
