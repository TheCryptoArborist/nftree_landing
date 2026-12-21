// NFTree.net rehearsal only. No wallet API, signatures, exports of transaction bytes or execution.
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
import {reviewConsent,consentText} from '../../marketplace/enrollment-pilot.mjs';
import {Transaction,TransactionDataBuilder} from '@mysten/sui/transactions';
import {bcs} from '@mysten/sui/bcs';
import {fromBase64,toBase64,toHex,deriveDynamicFieldID} from '@mysten/sui/utils';
import {admin} from '../../public/marketplace/admin/model.js';
import {allocation} from '../../public/marketplace/allocation.js';
import {market,listing,moduleName,listingFields,validateListing} from '../../public/marketplace/paused-listing.js';
const check=(ok,reason)=>{if(!ok)throw Error(reason)};
const read=`query EnrollmentSnapshot($market:SuiAddress!,$listing:SuiAddress!,$admin:SuiAddress!){
 chainIdentifier epoch{epochId referenceGasPrice}
 address(address:$admin){objects(first:50,filter:{type:"0x2::coin::Coin<0x2::sui::SUI>"}){nodes{address version digest contents{bcs}}}}
 checkpoint{timestamp sequenceNumber query{${listingFields}}}
}`;
const simulate=`query EnrollmentSimulation($tx:JSON!){
 simulateTransaction(transaction:$tx,checksEnabled:true,doGasSelection:false){
 effects{transaction{effects{status effectsBcs events(first:1){nodes{contents{json}}}
 objectChanges(first:6){pageInfo{hasNextPage} nodes{address outputState{asMoveObject{contents{type{repr} json}}}}}}}}}
}`;
async function query(query,variables){
 check(location.origin==='https://nftree.net' && [read,simulate].includes(query),'NFTree.net only');
 const r=await fetch('https://graphql.mainnet.sui.io/graphql',{method:'POST',credentials:'omit',redirect:'error',
 cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(20000)});
 const result=await r.json();
 check(r.ok&&!result.errors,result.errors?.[0]?.message||'Read failed');
 return result;
}
async function snapshot(){
 const result=await query(read,{market,listing,admin});
 const item=validateListing(result),{checkpoint,epoch,address}=result.data;
 const state=checkpoint.query.market.asMoveObject.contents.json;
 check(state.serial==='1' && state.admitted.size==='1' && state.resume_until==='0' &&
 ['members','plans','pending'].every(k=>state[k].size==='0'),'First pilot unavailable');
 return {item,state,epoch,coins:address.objects.nodes,cp:checkpoint.sequenceNumber,time:Date.parse(checkpoint.timestamp)};
}
async function scenario(s,mode,key,referrer){
 const buyer=key.toSuiAddress();
 const recipient=mode==='direct'?null:mode==='self'?buyer:referrer;
 const until=s.time+(mode==='expired'?-60000:840000);
 if(['referred','direct'].includes(mode)){
   const policy={buyer,recipient,mode,until,nonce:toHex(crypto.getRandomValues(new Uint8Array(32)))};
   const proof=recipient?{buyer,root:buyer,recipient}:null;
   const view={...s,checkpoint:s.cp,rows:{buyer:null,pending:null,root:null,referrer:null}};
   const encode=t=>new TextEncoder().encode(t);
   const signature=(await key.signPersonalMessage(encode(consentText(policy)))).signature;
   const verify=(text,sig,address)=>address===buyer&&key.getPublicKey().verifyPersonalMessage(encode(text),sig);
   const review=(p,r,v)=>reviewConsent(p,signature,verify,async()=>({proof:r,snapshot:v}));
   const plan=await review(policy,proof,view);
   check(plan.previewOnly&&!plan.payments&&plan.serial==='2','Plan');
   const reject=async(p,r,v)=>{try{await review(p,r,v)}catch{return}throw Error('Unsafe approval')};
   await reject({...policy,nonce:'a'.repeat(64)},proof,view);
   await reject({...policy,until:Date.now()-1},proof,view);
   await reject(policy,proof,{...view,state:{...s.state,paused:false}});
   await reject(policy,proof,{...view,state:{...s.state,serial:'2'}});
   await reject(policy,proof,{...view,item:{...s.item,price:'1'}});
   await reject(policy,proof,{...view,rows:{...view.rows,pending:{}}});
   await reject(policy,recipient?null:{buyer,root:buyer,recipient:referrer},view);
   if(recipient){
     await reject(policy,{...proof,root:referrer},view);
     await reject(policy,{...proof,recipient:buyer},view);
   }
 }
 const tx=new Transaction();
 tx.setSender(admin);
 tx.setGasPrice(s.epoch.referenceGasPrice);
 tx.setGasBudget(10000000);
 const coin=s.coins.find(c=>BigInt(bcs.u64().parse(fromBase64(c.contents.bcs).slice(32)))>=10000000n);
 check(coin,'No simulation coin');
 tx.setGasPayment([{objectId:coin.address,version:coin.version,digest:coin.digest}]);
 const m=tx.sharedObjectRef({objectId:market,initialSharedVersion:1,mutable:true});
 const clock=tx.sharedObjectRef({objectId:'0x6',initialSharedVersion:1,mutable:false});
 const args=[m,tx.pure.address(buyer),tx.pure.address(buyer),tx.pure.option('address',recipient),tx.pure.u64(until)];
 tx.moveCall({target:moduleName+'nominate',arguments:[...args,clock]});
 tx.moveCall({target:moduleName+'confirm_member',arguments:[...args,tx.pure.u64(mode==='wrongSerial'?3:2),clock]});
 const bytes=await tx.build();
 const result=await query(simulate,{tx:{bcs:{value:toBase64(bytes)}}});
 const e=result.data.simulateTransaction.effects.transaction.effects;
 const fx=bcs.TransactionEffects.parse(fromBase64(e.effectsBcs)).V2;
 check(fx.transactionDigest===TransactionDataBuilder.getDigestFromBytes(bytes),'Digest mismatch');
 if(!['referred','direct'].includes(mode)){
   check(fx.status.$kind==='Failure','Expected rejection');
   const {error,command}=fx.status.Failure;
   const [where,code]=error.MoveAbort;
   const [expected,fn,index]={self:['9','nominate','0'],expired:['4','window','0'],wrongSerial:['3','confirm_member','1']}[mode];
   check(code===expected&&where.functionName===fn&&command===index&&where.module.address+'::'+where.module.name+'::'===moduleName,'Unexpected abort');
   return {mode,rejected:true,code,fn};
 }
 check(e.status==='SUCCESS'&&fx.status.$kind==='Success'&&!e.events.nodes.length&&!e.objectChanges.pageInfo.hasNextPage,'Effects');
 const field=deriveDynamicFieldID(s.state.members.id,'address',bcs.Address.serialize(buyer).toBytes());
 const objects=new Map(e.objectChanges.nodes.map(x=>[x.address,x.outputState?.asMoveObject?.contents]));
 const changes=new Map(fx.changedObjects);
 const owner=id=>changes.get(id).outputState.ObjectWrite[1];
 check(objects.size===3&&changes.size===3&&[market,coin.address,field].every(id=>objects.has(id)&&changes.has(id)),'Unexpected object change');
 check(owner(market).Shared&&owner(coin.address).AddressOwner===admin&&owner(field).ObjectOwner===s.state.members.id,'Ownership');
 const state=objects.get(market).json;
 check(state.paused===true&&state.serial==='2'&&state.generation==='1'&&state.consents===15&&state.resume_until==='0'&&
 state.pending.size==='0'&&state.members.size==='1'&&state.plans.size==='0'&&state.admitted.size==='1','Market');
 const record=objects.get(field);
 const row=record.json.value;
 check(record.type.repr.endsWith(','+moduleName+'Member>')&&record.json.name===buyer&&row.root===buyer&&
 row.recipient===recipient&&row.until===String(until),'Member');
 const gas=fx.gasUsed,net=BigInt(gas.computationCost)+BigInt(gas.storageCost)-BigInt(gas.storageRebate);
 check(net>=0n&&net<=10000000n,'Gas');
 return {mode,estimatedGasMist:String(net),referralMist:allocation(s.item.price,!!recipient).referral,paused:state.paused};
}
export async function rehearse(){
 const s=await snapshot(),results=[];
 const random=()=>'0x'+toHex(crypto.getRandomValues(new Uint8Array(32)));
 const key=new Ed25519Keypair(),referrer=random();
 for(const mode of ['referred','direct','self','expired','wrongSerial'])results.push(await scenario(s,mode,key,referrer));
 const after=await snapshot();
 check(after.cp>s.cp,'Refresh checkpoint');
 return {before:s.cp,after:after.cp,paused:after.state.paused,members:after.state.members.size,pending:after.state.pending.size,results};
}
