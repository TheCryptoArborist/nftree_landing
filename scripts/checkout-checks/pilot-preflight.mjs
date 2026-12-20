import {liveCheck} from '../../marketplace/pool-live-check.mjs';
import {validatorReader,readMainnet} from '../../marketplace/pool-validator-reader.mjs';
import {verifyInclusion} from '../../marketplace/pool-evidence.mjs';
import {chain} from '../../marketplace/pool-sale.mjs';
const anchors=[
 [1263,327695371,'9s7eE2FRBf1rw5SiqSp24s2GV3U1fittMsmfE8HqHz4p'],
 [1248,321941526,'FCXQPesSRPvSPSpwnk4P31Ac23p7QGdbzLMgZasH6ZKE'],
 [1253,323875433,'81VE6MHohkSGyDgysMkhwu2tnRSMKcwvH6KRYR9Cmjki']
];
export async function run(){
 if(location.origin!=='https://nftree.net'||window.top!==window)throw Error('Wrong site');
 const resp=await fetch('/api/nftree-sale-pools',{credentials:'omit',cache:'no-store',redirect:'error'});
 const feed=await resp.json();
 if(!resp.ok||feed.source!=='sui-grpc'||feed.mintPriceMist!=='25000000000'||feed.pools.length!==4)throw Error('Pool feed');
 const check=await liveCheck();
 const output={origin:location.origin,feedAt:feed.fetchedAt,priceMist:feed.mintPriceMist,check,pools:[]};
 const readers=new Map();
 for(const {poolId,version,count} of feed.pools){
  if(!/^0x[a-f0-9]{64}$/.test(poolId)||!/^\d+$/.test(version))throw Error('Unexpected pool');
  const r=await readMainnet('{chainIdentifier object(address:"'+poolId+'",version:'+version+'){previousTransaction{digest effects{timestamp effectsDigest effectsBcs checkpoint{sequenceNumber digest summaryBcs contentBcs contentDigest epoch{epochId} validatorSignatures{signature signersMap}}}}}}',{});
  if(r.errors||r.data?.chainIdentifier!==chain)throw Error('Unavailable object evidence');
  const tx=r.data.object.previousTransaction,c=tx.effects.checkpoint;
  const [epoch,sequence,digest]=anchors.find(a=>a[0]+1===c.epoch.epochId);
  if(!readers.has(epoch))readers.set(epoch,validatorReader(readMainnet,{epoch,sequence,digest}));
  const proof=await readers.get(epoch).verifyCheckpoint(c);
  const fx=verifyInclusion(tx,proof);
  if(fx.lamportVersion!==String(version)||!fx.changedObjects.some(([id,o])=>id===poolId&&o.outputState.ObjectWrite))throw Error('Pool mismatch');
  if(poolId===check.archive.pool&&tx.digest!==check.archive.digest)throw Error('Pool changed');
  output.pools.push({poolId,version,count,digest:tx.digest,proof});
 }
 return output;
}
