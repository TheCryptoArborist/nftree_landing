// Fixed public inputs only. No receipt writer, database, buyer, wallet or payment dependency.
import {readMainnet,validatorReader} from './pool-validator-reader.mjs';
import {verifyInclusion} from './pool-evidence.mjs';
import {chain} from './pool-sale.mjs';
import {fromBase64,toBase58} from '@mysten/sui/utils';
import {TransactionDataBuilder} from '@mysten/sui/transactions';
const fields='sequenceNumber digest summaryBcs epoch{epochId} validatorSignatures{signature signersMap}';
const archived={epoch:1263,sequence:327695371,digest:'9s7eE2FRBf1rw5SiqSp24s2GV3U1fittMsmfE8HqHz4p'};
const digest='Da64RXmgZQDzdUqyi7PD2nJhKTeB3KgHJj9VxZn8q8y4';
const check=v=>{if(!v)throw Error('Unverified chain evidence')};
export async function liveCheck(){
 const start=Date.now();
 const live=validatorReader(readMainnet);
 const sale=await validatorReader(readMainnet,archived).sale(digest);
 check(sale.serial==='1213'&&sale.sequence===327974422);
 const before={epoch:1345,sequence:357470318,digest:'7nLL2SdwB2Vn2P72id4jEX8Nom6TxQzmQz6DEmK9BYe2'};
 const end=await readMainnet('{chainIdentifier epoch(epochId:1346){checkpoints(last:1){nodes{'+fields+'}}}}',{});
 check(!end.errors?.length&&end.data?.chainIdentifier===chain);
 const boundary=await validatorReader(readMainnet,before).verifyCheckpoint(end.data.epoch.checkpoints.nodes[0]);
 check(boundary.sequence===357829329&&boundary.digest==='3cpLhgJFT4Xy5DXB3BcuXTt6cJdq1EmgLBVhVrWZRAkb');
 const head=await live.preflight();
 const result=await readMainnet('{chainIdentifier checkpoint(sequenceNumber:'+(head.sequence-1)+'){'+fields+
  ' contentBcs contentDigest transactions(first:12){nodes{digest transactionBcs effects{timestamp status effectsDigest effectsBcs}}}}}',{});
 check(!result.errors?.length&&result.data?.chainIdentifier===chain);
 const c=result.data.checkpoint,previous=await live.verifyCheckpoint(c);
 check(previous.sequence+1===head.sequence);
 const next=await readMainnet('{chainIdentifier checkpoint(sequenceNumber:'+head.sequence+'){'+fields+'}}',{});
 check(!next.errors?.length&&next.data?.chainIdentifier===chain);
 const signed=next.data.checkpoint;
 check((await live.verifyCheckpoint(signed)).digest===head.digest&&toBase58(fromBase64(signed.summaryBcs).slice(59,91))===previous.digest);
 const tx=c.transactions.nodes.find(t=>{
  const raw=fromBase64(t.transactionBcs);
  return t.effects.status==='SUCCESS'&&raw[0]===0&&raw[1]===0&&TransactionDataBuilder.getDigestFromBytes(raw)===t.digest;
 });
 check(tx);
 verifyInclusion({...tx,effects:{...tx.effects,checkpoint:c}},previous);
 const age=Date.now()-head.timeMs;
 check(age>=-5000&&age<=60000);
 return {checked:new Date().toISOString(),durationMs:Date.now()-start,boundary,head,previous,transaction:tx.digest,
  archive:{digest,serial:sale.serial,pool:sale.pool,checkpoint:sale.sequence,coinVersion:sale.coin.version},age};
}
