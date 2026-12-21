import {permit,permitted} from './primary-publication.js';
import {Transaction} from '@mysten/sui/transactions';
import {bcs} from '@mysten/sui/bcs';
import {isValidTransactionDigest,fromBase64,toBase64,toHex} from '@mysten/sui/utils';
import {projectAdmin} from '../public/marketplace/payout-proof.js';
import moduleBytes from './sole-release.b64?raw';

export const checksum='5c32dba6ab90d1bb23903e66e4c2c0500be5ba41c4ddfbe1c0baa9362451e59b';
import {chain,budget,audit,prepareSigning} from './primary-signing.js';
const collection='f6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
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
  return {mist,pkg,created};
}
// Review builds a fixed transaction and simulates it without requesting wallet access.
export async function reviewRelease(signal){
  check(location.origin==='https://admin.nftree.net' && window.top===window);
  check(toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',fromBase64(moduleBytes))))===checksum);
  const {chainIdentifier,epoch,checkpoint}=await query(read,{},signal);
  check(chainIdentifier===chain && Math.abs(Date.now()-Date.parse(checkpoint.timestamp))<120000);
  check(permitted(permit.digest) && String(epoch.epochId)==='1348' && Date.parse(checkpoint.timestamp)<permit.until);
  const prior=await query('query PriorPublication($digest:String!){chainIdentifier transaction(digest:$digest){digest}}',{digest:permit.digest},signal);
  check(prior.chainIdentifier===chain);
  if(prior.transaction!==null)throw Error('published');
  const inspected=await preflight(signal,checkpoint);
  const tx=new Transaction();
  tx.setSender(projectAdmin);
  tx.setGasPayment([]);
  tx.setGasPrice(epoch.referenceGasPrice);
  tx.setGasBudget(budget);
  const nonce=permit.nonce;
  tx.setExpiration({ValidDuring:{minEpoch:String(epoch.epochId),maxEpoch:String(BigInt(epoch.epochId)+1n),
    minTimestamp:null,maxTimestamp:null,chain,nonce}});
  const [cap]=tx.publish({modules:[moduleBytes],dependencies:['0x1','0x2']});
  tx.transferObjects([cap],projectAdmin);
  const bytes=await tx.build();
  const digest=audit(bytes,moduleBytes,epoch,nonce);

  check(digest===permit.digest);
  const data=await query(simulate,{tx:{bcs:{value:toBase64(bytes)}}},signal);
  const {mist}=verify(data.simulateTransaction.effects.transaction.effects,epoch.epochId,digest);
  check(mist===1081726800n);
  const validUntil=Math.min(permit.until,Math.min(Date.now(),Date.parse(checkpoint.timestamp))+120000);
  check(Date.now()<validUntil && !signal.aborted);
  return {digest,validUntil,inspected,sign:await prepareSigning(bytes,digest,validUntil),cost:(Number(mist)/1e9).toFixed(9).replace(/\.?0+$/,'')+' SUI',checkpoint:checkpoint.sequenceNumber};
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
export async function verifyReceipt(digest,signal){
  check(location.origin==='https://admin.nftree.net' && window.top===window && isValidTransactionDigest(digest));
  const {chainIdentifier,transaction:t}=await query(receiptQuery,{digest},signal);
  check(chainIdentifier===chain && t?.digest===digest && t.effects.checkpoint?.sequenceNumber!=null);
  const bytes=fromBase64(t.transactionBcs);
  const v=bcs.TransactionData.parse(bytes).V1.expiration.ValidDuring;
  check(toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',fromBase64(moduleBytes))))===checksum);
  const {epochId,referenceGasPrice}=t.effects.epoch;
  check(BigInt(epochId)>=BigInt(v.minEpoch) && BigInt(epochId)<=BigInt(v.maxEpoch));
  check(audit(bytes,moduleBytes,{epochId:v.minEpoch,referenceGasPrice},v.nonce)===digest);
  const {pkg,created,mist}=verify(t.effects,epochId,digest);
  const current=await query(ownersQuery,{
    market:created.Market.id,upgrade:created.UpgradeCap.id
  },signal);
  check(current.chainIdentifier===chain && BigInt(current.checkpoint.sequenceNumber)>=BigInt(t.effects.checkpoint.sequenceNumber)
    && Math.abs(Date.now()-Date.parse(current.checkpoint.timestamp))<120000);
  for(const [key,{id,content}] of Object.entries(created)){
    const obj=current[key];
    check(obj.address===id && obj.asMoveObject.contents.type.repr===content.type.repr &&
      obj.asMoveObject.contents.bcs===content.bcs);
    check(key==='Market' ? obj.owner.__typename==='Shared' :
      obj.owner.__typename==='AddressOwner' && obj.owner.address.address===projectAdmin);
  }
  check(!signal.aborted);
  return ['Verified at checkpoint '+current.checkpoint.sequenceNumber+' · Market paused · 45C4 controls administration and upgrades',
    'Publication gas '+Number(mist)/1e9+' SUI','Package '+pkg,'Market '+created.Market.id,
    'UpgradeCap '+created.UpgradeCap.id].join('\n');
}


// Limited to packages whose upgrade capability is directly held by the admin.
async function preflight(signal,checkpoint){
  const data=await query(`query Funding($a:SuiAddress!){
    chainIdentifier checkpoint{sequenceNumber timestamp}
    address(address:$a){
      balance(coinType:"0x2::sui::SUI"){addressBalance}
      objects(first:50,filter:{type:"0x2::package::UpgradeCap"}){
        pageInfo{hasNextPage} nodes{contents{bcs}}
      }
    }
  }`,{a:projectAdmin},signal);
  check(data.chainIdentifier===chain && BigInt(data.checkpoint.sequenceNumber)>=BigInt(checkpoint.sequenceNumber));
  const {balance,objects}=data.address;
  check(!objects.pageInfo.hasNextPage);
  if(BigInt(balance.addressBalance)<BigInt(budget))throw Error('funding');
  const ids=objects.nodes.map(n=>{
    const raw=fromBase64(n.contents.bcs);
    check(raw.length===73);
    return '0x'+toHex(raw.slice(32,64));
  });
  for(let i=0;i<ids.length;i+=5){
    const batch=ids.slice(i,i+5);
    const fields=batch.map((id,j)=>'p'+j+':package(address:"'+id+'"){address modules(first:50){pageInfo{hasNextPage} nodes{name}}}').join(' ');
    const packages=await query('query Packages {chainIdentifier '+fields+'}',{},signal);
    check(packages.chainIdentifier===chain);
    batch.forEach((id,j)=>{
      const pkg=packages['p'+j];
      check(pkg.address===id && !pkg.modules.pageInfo.hasNextPage && pkg.modules.nodes.length>0);
      if(pkg.modules.nodes.some(m=>m.name==='dual'))throw Error('duplicate');
    });
  }
  return ids.length;
}

export async function beforePublication(digest,signal){
  check(permitted(digest));
  const fresh=await reviewRelease(signal);
  check(fresh.digest===digest && permitted(digest));
  return fresh.cost;
}
