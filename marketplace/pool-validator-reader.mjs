// Server configuration only. The anchor was verified from mainnet genesis
// through epoch 1346. It is not an eligibility checkpoint.
import {chain} from './pool-sale.mjs';
import {certificate,committee} from './pool-certificate.mjs';
import {verifyPoolEvidence,evidenceQuery} from './pool-evidence.mjs';
const anchor=Object.freeze({epoch:1346,sequence:357829329,digest:'3cpLhgJFT4Xy5DXB3BcuXTt6cJdq1EmgLBVhVrWZRAkb'});
const fields='sequenceNumber digest summaryBcs validatorSignatures{signature signersMap}';
const query=evidenceQuery.replace('summaryBcs','epoch{epochId} validatorSignatures{signature signersMap} summaryBcs');
const requireOk=value=>{if(!value)throw Error('Hold validator evidence')};
export function validatorReader(read,pin=anchor){
 const committees=new Map();
 const load=async(q,variables={})=>{
  const result=await read(q,variables);
  requireOk(!result.errors?.length&&result.data?.chainIdentifier===chain);
  return result.data;
 };
 async function forEpoch(epoch){
  requireOk(Number.isSafeInteger(epoch)&&epoch>pin.epoch&&epoch<=pin.epoch+4);
  for(let i=pin.epoch;i<epoch;i++){
   if(committees.has(i+1))continue;
   const d=await load('{chainIdentifier epoch(epochId:'+i+'){epochId checkpoints(last:1){nodes{'+fields+'}}}}');
   const rows=d.epoch?.checkpoints?.nodes;
   requireOk(d.epoch?.epochId===i&&rows?.length===1);
   const checkpoint=rows[0];
   const trusted=i===pin.epoch?pin:certificate(checkpoint,committees.get(i));
   const next=committee(checkpoint,trusted);
   requireOk(next.epoch===i+1);
   committees.set(i+1,next);
  }
  return committees.get(epoch);
 }
 return Object.freeze({
  async preflight(clock=Date.now){
   const {checkpoint}=await load('{chainIdentifier checkpoint{epoch{epochId} '+fields+'}}');
   const proof=certificate(checkpoint,await forEpoch(checkpoint.epoch.epochId));
   const age=clock()-proof.timeMs;
   // Reserve one epoch for rollover. Recovery can still inspect older signed sales.
   requireOk(proof.epoch<pin.epoch+4&&age>=-5000&&age<=60000);
   return proof;
  },
  async verifyCheckpoint(checkpoint){
   return certificate(checkpoint,await forEpoch(checkpoint.epoch.epochId));
  },
  async sale(digest){
   requireOk(typeof digest==='string'&&/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(digest));
   const data=await load(query,{digest});
   const checkpoint=data.transaction.effects.checkpoint;
   const proof=certificate(checkpoint,await forEpoch(checkpoint.epoch.epochId));
   return verifyPoolEvidence(data,digest,proof);
  }
 });
}
export async function readMainnet(query,variables){
 const response=await fetch('https://graphql.mainnet.sui.io/graphql',{method:'POST',
  headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables}),
  signal:AbortSignal.timeout(12000),credentials:'omit',redirect:'error',cache:'no-store'});
 requireOk(response.ok);
 return response.json();
}
