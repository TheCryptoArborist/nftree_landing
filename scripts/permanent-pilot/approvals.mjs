import {Transaction} from '@mysten/sui/transactions';
import {toBase64} from '@mysten/sui/utils';
import {Ed25519PublicKey} from '@mysten/sui/keypairs/ed25519';
import {fromHex} from '@mysten/sui/utils';
import {check,id} from '../two-wallet/model.mjs';

export async function draft(address,step){
 const {market,action,row,until,serial}=step;
 check(['nominate','confirm_member'].includes(action),'unexpected action');
 const t=new Transaction();
 t.setSender(address);t.setGasPayment([]);t.setGasPrice(1);t.setGasBudget(0);t.setExpiration({Epoch:0});
 const args=[t.sharedObjectRef({objectId:market,initialSharedVersion:'1',mutable:true}),
  t.pure.address(row.buyer),t.pure.address(row.root),t.pure.option('address',row.recipient),t.pure.u64(until)];
 if(action==='confirm_member')args.push(t.pure.u64(serial));
 args.push(t.object.clock());
 t.moveCall({target:'0x0::dual::'+action,arguments:args});
 return t;
}
export async function approvals(operators,rows,confirm){
 const [owner,developer]=operators;
 check(owner.address!==developer.address,'one operator');
 const members={};
 const market=id(),until=Date.now()+60000,registry={};
 const authorize=async(w,step)=>{
  const t=await draft(w.address,step),bytes=await t.build();
  const answer=await window.approvalSign(w.address,step);
  const key=new Ed25519PublicKey(fromHex(w.pub));
  check(key.toSuiAddress()===w.address&&toBase64(bytes)===answer.bytes&&
    await key.verifyTransaction(bytes,answer.signature),'changed approval');
  return answer;
 };
 for(const [i,row] of rows.entries()){
  const step={market,until,row,serial:i+1,action:'nominate'};
  await authorize(owner,step);
  check(!registry[row.buyer],'duplicate registration');
  if(row.root!==row.buyer)check(registry[row.root]?.ref===row.recipient,'missing root');
  const confirmation=await confirm(row,members,{...row,market,generation:1,currentGeneration:1,
    serial:i+1,until},market,Date.now());
  const answer=await authorize(developer,confirmation);
  const altered=await draft(developer.address,{...confirmation,row:{...row,recipient:id()}});
  check(!await new Ed25519PublicKey(fromHex(developer.pub)).verifyTransaction(await altered.build(),answer.signature),'redirect');
  members[row.buyer]=row;
  registry[row.buyer]={root:row.root,ref:row.recipient,permanent:true};
 }
 return {market,registry};
}
