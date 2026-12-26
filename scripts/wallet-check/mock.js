import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
const kp=Ed25519Keypair.generate(),chains=['sui:mainnet'],accounts=[{address:kp.toSuiAddress(),chains}];
window.calls=0;
const wallet={name:'Slush',chains,accounts,features:{
 'standard:connect':{async connect(){
  window.connected=true;
  if(window.scenario==='connectTimeout')await new Promise(resolve=>window.resume=resolve);
  return {accounts:window.scenario==='multiple'?[...accounts,...accounts]:accounts};
 }},
 'sui:signPersonalMessage':{async signPersonalMessage({message}){
  window.personalCalls=(window.personalCalls||0)+1;
  if(window.scenario==='decline')throw Error('Declined');
  if(window.scenario==='switchMessage')accounts.splice(0);
  if(['overlap','pageHide'].includes(window.scenario)){
   const id=window.personalCalls;
   await new Promise(resolve=>window['reply'+id]=resolve);
  }
  if(['stall','stop'].includes(window.scenario)&&window.personalCalls===1)
   await new Promise(resolve=>window.resume=resolve);
  const response=await (window.scenario==='wrong'?Ed25519Keypair.generate():kp).signPersonalMessage(message);
  if(window.scenario==='different')response.bytes='AA==';
  if(window.scenario==='zkLogin')response.signature='BQ==';
  return response;
 }},
 'sui:signTransaction':{async signTransaction({transaction}){
  const d=transaction.getData();
  if(d.commands.length||Number(d.expiration.Epoch)!==1||BigInt(d.gasData.payment[0].objectId)!==0n)throw Error();
  window.calls++;
  if(window.scenario==='cancel')throw Error();
  if(window.scenario==='switch')accounts.splice(0);
  if(window.scenario==='txTimeout')await new Promise(resolve=>window.resume=resolve);
  const signed=await kp.signTransaction(await transaction.build());
  if(window.scenario==='tamper')signed.bytes='AA==';
  return signed;
 }}
}};
window.addEventListener('wallet-standard:app-ready',({detail})=>detail.register(wallet));
