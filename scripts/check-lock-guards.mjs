export function checkGuards({checkReceipt,checkEffects,minimum}){
 const wallet='0x'+'a'.repeat(64),other='0x'+'b'.repeat(64),id='0x'+'c'.repeat(64);
 const coin='0x6c5a609f6d0288523ce4a6ed87d19ae127f62073ab75fd9b0b1c9b455d4895cf::tree::TREE';
 const prefix='0x4a77289a2cd3d54c18f16a17cc7fe7b8890322e60e566df8683391d5a479f7ec::tree_lock::';
 const type=prefix+'TreeLock<'+coin+'>';
 const at=1800000000000,item={id,amount:1000000000000n,at};
 const dates={locked_at_ms:String(at-2592000000),unlock_at_ms:String(at)};
 const obj={address:id,owner:{address:{address:wallet}},asMoveObject:{contents:{
  type:{repr:type},json:{owner:wallet,id,funds:String(item.amount),...dates}}}};
 let count=0;
 function reject(fn){
  try{fn()}catch{count++;return}
  throw Error('Unexpected TREE approval at case '+count);
 }
 checkReceipt(obj,item,wallet,String(at));
 reject(()=>checkReceipt(obj,item,wallet,String(at-1)));
 reject(()=>checkReceipt(obj,item,other,String(at)));
 reject(()=>checkReceipt({...obj,owner:null},item,wallet,String(at)));
 reject(()=>checkReceipt(obj,{...item,amount:minimum+1n},wallet,String(at)));
 for(const unlock of [false,true]){
  const owner={address:wallet,kind:'ADDRESS'};
  const row={address:wallet,amount:String(unlock?item.amount:-item.amount),coinType:coin};
  const event={type:{repr:prefix+(unlock?'TreeUnlocked':'TreeLocked')},
    json:{owner:wallet,lock_id:id,amount_raw:String(item.amount),...dates}};
  const lock={objectId:id,objectType:type,idOperation:unlock?'DELETED':'CREATED',
   [unlock?'inputOwner':'outputOwner']:owner};
  const proof={status:'SUCCESS',balanceChangesJson:[row,{address:wallet,coinType:'0x2::sui::SUI',amount:'-20000'}],
   events:{nodes:[{contents:event}]},effectsJson:{changedObjects:[lock]}};
  const verify=p=>checkEffects(p,wallet,unlock?item:null);
  verify(proof);
  for(const mutate of [
   p=>p.status='FAILURE',p=>p.balanceChangesJson[0].amount=String(BigInt(row.amount)+1n),
   p=>p.balanceChangesJson[0].coinType='fake',p=>p.balanceChangesJson.push({...row,address:other}),
   p=>p.events.nodes=[],p=>p.events.nodes[0].contents.json.owner=other,
   p=>p.events.nodes[0].contents.json.lock_id=other,p=>p.effectsJson.changedObjects.push(lock),
   p=>p.effectsJson.changedObjects[0][unlock?'inputOwner':'outputOwner'].address=other,
   p=>p.effectsJson.changedObjects[0].idOperation='NONE',
   p=>p.events.nodes[0].contents.json[unlock?'amount_raw':'unlock_at_ms']='1800000000001'
  ]){
   const bad=structuredClone(proof);
   mutate(bad);
   reject(()=>verify(bad));
  }
 }
 return count+' unsafe cases rejected, 3 valid cases accepted';
}
