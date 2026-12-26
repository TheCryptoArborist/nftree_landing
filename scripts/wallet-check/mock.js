import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
const kp=Ed25519Keypair.generate(),chains=['sui:mainnet'],accounts=[{address:kp.toSuiAddress(),chains}];
window.calls=0;
const wallet={name:'Slush',chains,accounts,features:{
 'standard:connect':{async connect(){return {accounts}}},
 'sui:signPersonalMessage':{async signPersonalMessage({message}){
  window.personalCalls=(window.personalCalls||0)+1;
  return (window.wrong?Ed25519Keypair.generate():kp).signPersonalMessage(message);
 }},
 'sui:signTransaction':{async signTransaction({transaction}){
  const d=transaction.getData();
  if(d.commands.length||Number(d.expiration.Epoch)!==1||BigInt(d.gasData.payment[0].objectId)!==0n)throw Error();
  window.calls++;
  const signed=await kp.signTransaction(await transaction.build());
  if(window.tamper)signed.bytes='AA==';
  return signed;
 }}
}};
window.addEventListener('wallet-standard:app-ready',({detail})=>detail.register(wallet));
