import {Transaction,TransactionDataBuilder} from '@mysten/sui/transactions';
import {bcs} from '@mysten/sui/bcs';
import {isValidTransactionDigest,fromBase64,toBase64,toHex} from '@mysten/sui/utils';
import {projectAdmin} from '../public/marketplace/payout-proof.js';
import moduleBytes from './sole-release.b64?raw';

export const checksum='5c32dba6ab90d1bb23903e66e4c2c0500be5ba41c4ddfbe1c0baa9362451e59b';
import {chain,budget,audit} from './primary-signing.js';
const collection='f6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
import {roles,destinations} from '../public/marketplace/payout-proof.js';
export const release=Object.freeze({
  "digest": "DLM3q9TYkd35nwnHDGth4GeG5w4vpTvynynz5QzpSUK5",
  "pkg": "0x32dbc1d663ebe44154a11109c10a906ffd4c27e07137ff70d515a7280a635db3",
  "market": "0x161a421c6a2a1abde5ebde045c9f9c57c7b63dcc715b36e9f7cf311485b6798d",
  "upgrade": "0x391c1e49b6438a82fcc5691d5e55348c43cd83d7251a413359db6fcda29ccc00"
});
const read='query ReleaseNetwork {chainIdentifier epoch{epochId referenceGasPrice} checkpoint{sequenceNumber timestamp}}';
const simulate=`query ReleaseCheck($tx: JSON!){
 simulateTransaction(transaction:$tx,checksEnabled:true,doGasSelection:false){
  effects{transaction{effects{effectsBcs objectChanges(first:50){
    pageInfo{hasNextPage}
    nodes{address outputState{asMoveObject{contents{bcs type{repr}}}}}
  }}}}
 }
}`;
function check(ok){if(!ok)throw Error('Unverified simulation');}
async function query(query,variables,signal){
  const response=await fetch('https://graphql.mainnet.sui.io/graphql',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables}),
    credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal
  });
  check(response.ok);
  const {data,errors}=await response.json();
  check(data && !errors?.length);
  return data;
}
function verify(fx,epoch,digest){
  const result=bcs.TransactionEffects.parse(fromBase64(fx.effectsBcs)).V2;
  check(result.transactionDigest===digest && result.gasObjectIndex==null);
  check(result.status.$kind==='Success' && result.executedEpoch===String(epoch));
  const changes=result.changedObjects;
  const packages=changes.filter(([,x])=>x.outputState.PackageWrite);
  const objects=changes.filter(([,x])=>x.outputState.ObjectWrite);
  check(packages.length===1 && objects.length===2 && !fx.objectChanges.pageInfo.hasNextPage);
  const pkg=packages[0][0];
  const created={};
  const required=new Set([pkg+'::dual::Market','0x'+'2'.padStart(64,'0')+'::package::UpgradeCap']);
  for(const [id,x] of objects){
    check(x.idOperation.$kind==='Created');
    const owner=x.outputState.ObjectWrite[1];
    const content=fx.objectChanges.nodes.find(n=>n.address===id).outputState.asMoveObject.contents;
    const type=content.type.repr;
    check(required.delete(type));
    created[type.split('::').pop()]={id,content};
    const raw=fromBase64(content.bcs);
    check('0x'+toHex(raw.slice(0,32))===id);
    if(type.endsWith('::Market')){
      // UID, collection, paused, generation 1, serial, consents, resume deadline, four empty tables.
      check(owner.Shared && raw.length===300 && raw[32]===collection.length &&
        new TextDecoder().decode(raw.slice(33,114))===collection && raw[114]===1 &&
        raw[115]===1 && raw.slice(116,140).every(v=>!v) &&
        [172,212,252,292].every(i=>raw.slice(i,i+8).every(v=>!v)));
    }else{
      check(owner.AddressOwner===projectAdmin);
      if(type.endsWith('::UpgradeCap'))check('0x'+toHex(raw.slice(32,64))===pkg);
    }
  }
  check(required.size===0);
  const g=result.gasUsed;
  const mist=BigInt(g.computationCost)+BigInt(g.storageCost)-BigInt(g.storageRebate);
  check(mist>0n && mist<=BigInt(budget));
  return {mist,pkg,created,version:result.lamportVersion};
}
// A receipt must be finalized, contain the exact release and still have its initial controls.
const receiptQuery=`query PublicationReceipt($digest:String!){
 chainIdentifier
 transaction(digest:$digest){
  digest transactionBcs
  effects{effectsBcs epoch{epochId referenceGasPrice} checkpoint{sequenceNumber}
   objectChanges(first:50){pageInfo{hasNextPage}
    nodes{address outputState{asMoveObject{contents{bcs type{repr}}}}}
   }
  }
 }
}`;
const ownersQuery=`query CurrentControls($market:SuiAddress!,$upgrade:SuiAddress!){
 chainIdentifier checkpoint{sequenceNumber timestamp}
 Market:object(address:$market){...Control}

 UpgradeCap:object(address:$upgrade){...Control}
}
fragment Control on Object{
 address owner{__typename ... on AddressOwner{address{address}}}
 asMoveObject{contents{bcs type{repr}}}
}`;
async function loadMarket(digest,signal){
  check(digest===release.digest);
  check(location.origin==='https://admin.nftree.net' && window.top===window && isValidTransactionDigest(digest));
  const {chainIdentifier,transaction:t}=await query(receiptQuery,{digest},signal);
  check(chainIdentifier===chain && t?.digest===digest && t.effects.checkpoint?.sequenceNumber!=null);
  const bytes=fromBase64(t.transactionBcs);
  const v=bcs.TransactionData.parse(bytes).V1.expiration.ValidDuring;
  check(toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',fromBase64(moduleBytes))))===checksum);
  const {epochId,referenceGasPrice}=t.effects.epoch;
  check(BigInt(epochId)>=BigInt(v.minEpoch) && BigInt(epochId)<=BigInt(v.maxEpoch));
  check(audit(bytes,moduleBytes,{epochId:v.minEpoch,referenceGasPrice},v.nonce)===digest);
  const {pkg,created,mist,version}=verify(t.effects,epochId,digest);
  check(pkg===release.pkg && created.Market.id===release.market && created.UpgradeCap.id===release.upgrade);
  const current=await query(ownersQuery,{
    market:created.Market.id,upgrade:created.UpgradeCap.id
  },signal);
  check(current.chainIdentifier===chain && BigInt(current.checkpoint.sequenceNumber)>=BigInt(t.effects.checkpoint.sequenceNumber)
    && Math.abs(Date.now()-Date.parse(current.checkpoint.timestamp))<120000);
  const market=fromBase64(current.Market.asMoveObject.contents.bcs);
  const consents=market[131]; // UID, collection, paused, generation, serial, consents
  check(market.length===300 && consents<=15);
  for(const [key,{id,content}] of Object.entries(created)){
    const obj=current[key];
    check(obj.address===id && obj.asMoveObject.contents.type.repr===content.type.repr &&
      (key==='Market' ? sameExceptConsent(market,fromBase64(content.bcs)) : obj.asMoveObject.contents.bcs===content.bcs));
    check(key==='Market' ? obj.owner.__typename==='Shared' :
      obj.owner.__typename==='AddressOwner' && obj.owner.address.address===projectAdmin);
  }
  check(!signal.aborted);
  return {market,version,consents,checkpoint:current.checkpoint,report:['Verified at checkpoint '+current.checkpoint.sequenceNumber+' · Market paused · 45C4 controls administration and upgrades',
    'Publication gas '+Number(mist)/1e9+' SUI','Package '+pkg,'Market '+created.Market.id,
    'UpgradeCap '+created.UpgradeCap.id].join('\n')};
}



function sameExceptConsent(a,b){
  return a.length===b.length && a.every((v,i)=>i===131 || v===b[i]);
}
export async function verifyReceipt(digest,signal){
  return (await loadMarket(digest,signal)).report;
}

function balance(encoded){
  const raw=fromBase64(encoded);
  check(raw.length===40);
  return new DataView(raw.buffer,raw.byteOffset,raw.byteLength).getBigUint64(32,true);
}

// Check the encoded transaction independently of the builder and simulated effects.
function auditPayout(bytes,i,state,coin,epoch,nonce){
  const {sender,gasData,expiration,kind}=bcs.TransactionData.parse(bytes).V1;
  check(sender===destinations[i] && gasData.owner===sender && gasData.budget==='10000000' &&
    gasData.price===String(epoch.referenceGasPrice) && BigInt(gasData.price)>0n);
  const [payment]=gasData.payment;
  check(coin ? gasData.payment.length===1 && payment.objectId===coin.address &&
    payment.version===String(coin.version) && payment.digest===coin.digest : gasData.payment.length===0);
  const valid=expiration.ValidDuring;
  check(valid.chain===chain && valid.nonce===nonce && valid.minEpoch===String(epoch.epochId) &&
    valid.maxEpoch===String(BigInt(epoch.epochId)+1n) && valid.minTimestamp==null && valid.maxTimestamp==null);
  const {inputs,commands}=kind.ProgrammableTransaction;
  check(inputs.length===1 && commands.length===1);
  const shared=inputs[0].Object.SharedObject;
  check(shared.objectId===release.market && shared.mutable===true &&
    shared.initialSharedVersion===String(state.version));
  const call=commands[0].MoveCall;
  check(call.package===release.pkg && call.module==='dual' && call.function==='confirm_payout' &&
    call.typeArguments.length===0 && call.arguments.length===1 && call.arguments[0].Input===0);
  return TransactionDataBuilder.getDigestFromBytes(bytes);
}

// Construct only unsigned, single-call simulations. Discard all transaction bytes.
async function preview(state,epoch,i,signal,prepare){
  const sender=destinations[i], bit=1<<i;
  check(i>=0 && i<4 && !(state.consents & bit));
  const tx=new Transaction();
  tx.setSender(sender);
  const funding=await query(`query Gas($a:SuiAddress!){
    chainIdentifier address(address:$a){
      balance(coinType:"0x2::sui::SUI"){addressBalance}
      objects(first:50,filter:{type:"0x2::coin::Coin<0x2::sui::SUI>"}){nodes{address version digest contents{bcs}}}
    }
  }`,{a:sender},signal);
  check(funding.chainIdentifier===chain);
  const coin=BigInt(funding.address.balance.addressBalance)>=10000000n ? null :
    funding.address.objects.nodes.find(n=>balance(n.contents.bcs)>=10000000n);
  check(coin!==undefined);
  tx.setGasPayment(coin?[{objectId:coin.address,version:coin.version,digest:coin.digest}]:[]);
  const budgetMist=10000000;
  tx.setGasBudget(budgetMist);
  tx.setGasPrice(epoch.referenceGasPrice);
  const nonce=crypto.getRandomValues(new Uint32Array(1))[0];
  tx.setExpiration({ValidDuring:{minEpoch:String(epoch.epochId),maxEpoch:String(BigInt(epoch.epochId)+1n),
    minTimestamp:null,maxTimestamp:null,chain,nonce}});
  tx.moveCall({target:release.pkg+'::dual::confirm_payout',arguments:[
    tx.sharedObjectRef({objectId:release.market,initialSharedVersion:state.version,mutable:true})
  ]});
  const bytes=await tx.build();
  const digest=auditPayout(bytes,i,state,coin,epoch,nonce);
  check(digest===await tx.getDigest());
  const encoded=toBase64(bytes);
  const mist=await simulateExact(signal);
  const row={mist,digest,budgetMist};
  if(prepare && (i===0 || (state.consents & 1)===1)){
    row.action=await prepare({sender,digest,encoded,checkpointTime:state.checkpoint.timestamp,checkPending:async signal=>{
      const latest=await loadMarket(release.digest,signal);
      check(latest.consents===state.consents &&
        BigInt(latest.checkpoint.sequenceNumber)>=BigInt(state.checkpoint.sequenceNumber));
      check(await simulateExact(signal)===mist);
      return latest.checkpoint.timestamp;
    },verify:async signal=>{
      const {transaction:t,chainIdentifier}=await query(receiptQuery,{digest},signal);
      check(chainIdentifier===chain && t?.digest===digest && t.transactionBcs===encoded &&
        t.effects.checkpoint?.sequenceNumber!=null);
      const result=bcs.TransactionEffects.parse(fromBase64(t.effects.effectsBcs)).V2;
      check(result.status.$kind==='Success' && result.transactionDigest===digest);
      const latest=await loadMarket(release.digest,signal);
      check((latest.consents & bit)!==0 &&
        BigInt(latest.checkpoint.sequenceNumber)>=BigInt(t.effects.checkpoint.sequenceNumber));
      return latest.checkpoint.sequenceNumber;
    }});
  }
  return row;

  async function simulateExact(signal){
    check(auditPayout(bytes,i,state,coin,epoch,nonce)===digest);
    const data=await query(simulate,{tx:{bcs:{value:toBase64(bytes)}}},signal);
    const fx=data.simulateTransaction.effects.transaction.effects;
    const result=bcs.TransactionEffects.parse(fromBase64(fx.effectsBcs)).V2;
    check(result.status.$kind==='Success' && result.transactionDigest===digest &&
      result.changedObjects.length===2 &&
      result.changedObjects.find(([id])=>id===release.market)[1].outputState.ObjectWrite[1].Shared && !fx.objectChanges.pageInfo.hasNextPage);
    const content=fx.objectChanges.nodes.find(x=>x.address===release.market).outputState.asMoveObject.contents;
    const after=fromBase64(content.bcs);
    check(content.type.repr===release.pkg+'::dual::Market' && sameExceptConsent(after,state.market) &&
      after[131]===(state.consents|bit));
    const gas=result.gasUsed;
    const cost=BigInt(gas.computationCost)+BigInt(gas.storageCost)-BigInt(gas.storageRebate);
    check(cost>=0n && cost<=BigInt(budgetMist));
    const [id,fee]=result.changedObjects.find(([key])=>key!==release.market);
    const sui='0x'+'2'.padStart(64,'0');
    if(coin){
      const gasCoin=fx.objectChanges.nodes.find(n=>n.address===id).outputState.asMoveObject.contents;
      check(id===coin.address && fee.outputState.ObjectWrite[1].AddressOwner===sender &&
        gasCoin.type.repr===sui+'::coin::Coin<'+sui+'::sui::SUI>' &&
        balance(coin.contents.bcs)-balance(gasCoin.bcs)===cost);
    }else{
      const debit=fee.outputState.AccumulatorWriteV1;
      check(debit.address.address===sender && debit.address.ty===sui+'::balance::Balance<'+sui+'::sui::SUI>' &&
        debit.operation.Split && BigInt(debit.value.Integer)===cost);
    }
    return Number(cost);
  }
}

export async function payoutReview(signal,onlyAddress,prepare){
  if(prepare)check(destinations.includes(onlyAddress));
  if(onlyAddress!==undefined)check(destinations.includes(onlyAddress));
  const state=await loadMarket(release.digest,signal);
  const {epoch,chainIdentifier}=await query(read,{},signal);
  check(chainIdentifier===chain);
  const wallets=await Promise.all(destinations.map(async(address,i)=>{
    const row={address,role:roles[i],confirmed:Boolean(state.consents & (1<<i))};
    if(!row.confirmed && (!prepare || i===0 || (state.consents & 1)) && (onlyAddress===undefined || address===onlyAddress))Object.assign(row,await preview(state,epoch,i,signal,prepare));
    return row;
  }));
  const latest=await loadMarket(release.digest,signal);
  check(latest.consents===state.consents && BigInt(latest.checkpoint.sequenceNumber)>=BigInt(state.checkpoint.sequenceNumber));
  return {wallets,checkpoint:latest.checkpoint.sequenceNumber};
}
