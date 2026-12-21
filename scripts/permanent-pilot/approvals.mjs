import {Transaction} from '@mysten/sui/transactions';
import {toBase64} from '@mysten/sui/utils';
import {Ed25519PublicKey} from '@mysten/sui/keypairs/ed25519';
import {fromHex} from '@mysten/sui/utils';
import {check,id} from '../two-wallet/model.mjs';

export async function draft(address,step){
 const {market,action,row,until}=step;
 check(action==='confirm_member','unexpected action');
 const t=new Transaction();
 t.setSender(address);t.setGasPayment([]);t.setGasPrice(1);t.setGasBudget(0);t.setExpiration({Epoch:0});
 const args=[t.sharedObjectRef({objectId:market,initialSharedVersion:'1',mutable:true}),
  t.pure.address(row.buyer),t.pure.address(row.root),t.pure.option('address',row.recipient),t.pure.u64(until)];
 // One disposable signature. Use the actual result of nomination for confirmation.
 const clock=t.object.clock();
 const serial=t.moveCall({target:'0x0::dual::nominate',arguments:[...args,clock]});
 t.moveCall({target:'0x0::dual::confirm_member',arguments:[...args,serial,clock]});
 return t;
}
export async function approvals(operators,rows,confirm){
 const [owner]=operators;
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
  check(!registry[row.buyer],'duplicate registration');
  if(row.root!==row.buyer)check(registry[row.root]?.ref===row.recipient,'missing root');
  const confirmation=await confirm(row,members,{...row,market,generation:1,currentGeneration:1,
    serial:i+1,until},market,Date.now());
  const answer=await authorize(owner,confirmation);
  const altered=await draft(owner.address,{...confirmation,row:{...row,recipient:id()}});
  check(!await new Ed25519PublicKey(fromHex(owner.pub)).verifyTransaction(await altered.build(),answer.signature),'redirect');
  members[row.buyer]=row;
  registry[row.buyer]={root:row.root,ref:row.recipient,permanent:true};
 }
 return {market,registry};
}
