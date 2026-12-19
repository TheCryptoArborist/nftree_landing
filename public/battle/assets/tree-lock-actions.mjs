export const minimum=1000000000000n;
const period=2592000000;
const pkg='0x4a77289a2cd3d54c18f16a17cc7fe7b8890322e60e566df8683391d5a479f7ec';
const moduleId=pkg+'::tree_lock::';
const coin='0x6c5a609f6d0288523ce4a6ed87d19ae127f62073ab75fd9b0b1c9b455d4895cf::tree::TREE';
const receiptType=moduleId+'TreeLock<'+coin+'>';
const fields='status balanceChangesJson effectsJson events(first:5){nodes{contents{type{repr} json}}}';
const address=id=>typeof id==='string'&&/^0x[0-9a-f]{64}$/.test(id);
const timestamp=t=>typeof t==='string'&&/^\d{13}$/.test(t);
function requireProof(ok){
 if(!ok)throw Error('Cannot verify TREE amount, lock duration or receipt ownership.');
}
export function checkReceipt(obj,item,wallet,clock){
 const c=obj?.asMoveObject?.contents,j=c?.json;
 requireProof(address(wallet)&&address(item.id)&&obj?.address===item.id&&c?.type?.repr===receiptType&&
   obj.owner?.address?.address===wallet&&j?.owner===wallet&&j.id===item.id&&
   item.amount>=minimum&&j.funds===String(item.amount)&&timestamp(j.locked_at_ms)&&
   timestamp(j.unlock_at_ms)&&Number(j.unlock_at_ms)===item.at&&item.at-Number(j.locked_at_ms)===period);
 if(!timestamp(clock)||Number(clock)<item.at)throw Error('The Sui clock has not confirmed maturity. Check again later.');
}
export function checkEffects(e,wallet,item){
 const unlock=!!item, amount=unlock?item.amount:minimum;
 requireProof(address(wallet)&&amount>=minimum&&e?.status==='SUCCESS'&&Array.isArray(e.balanceChangesJson));
 let change=0n;
 for(const row of e.balanceChangesJson){
  requireProof(row.address===wallet&&typeof row.amount==='string'&&/^-?\d+$/.test(row.amount));
  if(row.coinType===coin)change+=BigInt(row.amount);
  else requireProof(/^0x0*2::sui::SUI$/.test(row.coinType));
 }
 requireProof(change===(unlock?amount:-amount));
 const events=e.events?.nodes;
 requireProof(events?.length===1);
 const event=events[0].contents, j=event?.json;
 requireProof(event?.type?.repr===moduleId+(unlock?'TreeUnlocked':'TreeLocked')&&
   j?.owner===wallet&&address(j.lock_id)&&j.amount_raw===String(amount));
 if(unlock)requireProof(j.lock_id===item.id);
 else requireProof(timestamp(j.locked_at_ms)&&timestamp(j.unlock_at_ms)&&Number(j.unlock_at_ms)-Number(j.locked_at_ms)===period);
 const locks=e.effectsJson?.changedObjects?.filter(x=>x.objectType===receiptType);
 requireProof(locks?.length===1&&locks[0].objectId===j.lock_id&&locks[0].idOperation===(unlock?'DELETED':'CREATED'));
 const owner=unlock?locks[0].inputOwner:locks[0].outputOwner;
 requireProof(owner?.kind==='ADDRESS'&&owner.address===wallet);
 return j;
}
async function request(client,query,variables){
 const r=await client.query({query,variables});
 if(r.errors?.length||!r.data)throw Error('Sui read unavailable');
 return r.data;
}
export async function preview(wallet,item){
 requireProof(address(wallet));
 const {Transaction,SuiGraphQLClient,url,setRerollWindow}=await import('./tree-reroll-v3.js');
 const signal=AbortSignal.timeout(30000);
 const client=new SuiGraphQLClient({network:'mainnet',url,fetch:(u,o)=>fetch(u,{...o,signal})});
 const tx=new Transaction();
 tx.setSender(wallet);
 if(item){
  const {object,clock}=await request(client,`query Lock($id:SuiAddress!){
    object(address:$id){address owner{... on AddressOwner{address{address}}} asMoveObject{contents{type{repr} json}}}
    clock:object(address:"0x6"){asMoveObject{contents{json}}}
   }`,{id:item.id});
  checkReceipt(object,item,wallet,clock?.asMoveObject?.contents?.json?.timestamp_ms);
  tx.moveCall({target:moduleId+'unlock',typeArguments:[coin],arguments:[tx.object(item.id),tx.object('0x6')]});
 }else{
  const {balance}=await client.getBalance({owner:wallet,coinType:coin,signal});
  if(BigInt(balance.balance)<minimum)throw Error('You need 1,000,000 liquid TREE for this lock.');
  const payment=tx.coin({type:coin,balance:minimum});
  tx.moveCall({target:moduleId+'lock',typeArguments:[coin],arguments:[payment,tx.object('0x6')]});
 }
 await setRerollWindow(tx,client,signal);
 const bytes=await tx.build({client});
 const resolved=Transaction.from(bytes);
 const {simulateTransaction}=await request(client,
  'query Preview($tx:JSON!){simulateTransaction(transaction:$tx,checksEnabled:true,doGasSelection:false){effects{'+fields+'}}}',
  {tx:{bcs:{value:btoa(String.fromCharCode(...bytes))}}});
 const proof=checkEffects(simulateTransaction.effects,wallet,item);
 const json=await resolved.toJSON(),digest=await resolved.getDigest();
 return {wallet,item,proof,digest,until:performance.now()+60000,transaction:{toJSON:async()=>json}};
}
export async function confirm(wallet,item,digest){
 requireProof(address(wallet)&&/^[1-9A-HJ-NP-Za-km-z]{42,44}$/.test(digest));
 const {SuiGraphQLClient,url}=await import('./tree-reroll-v3.js');
 const client=new SuiGraphQLClient({network:'mainnet',url,fetch:(u,o)=>fetch(u,{...o,signal:AbortSignal.timeout(8000)})});
 const {transaction:t}=await request(client,'query Confirm($d:String!){transaction(digest:$d){digest sender{address} effects{'+fields+'}}}',{d:digest});
 if(!t)return null;
 requireProof(t.digest===digest&&t.sender?.address===wallet);
 if(t.effects.status==='FAILURE')return {failed:true};
 return checkEffects(t.effects,wallet,item);
}
