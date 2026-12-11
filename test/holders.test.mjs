import test from 'node:test';import assert from 'node:assert/strict';
import {rankHolders,PROJECT_WALLETS} from '../scripts/holders/ranking.mjs';
const id=n=>'0x'+n.toString(16).padStart(64,'0');
const nft=(n,owner)=>({nftreeObjectId:id(n),ownerAddress:owner,confidence:'verified-at-checkpoint'});
const snapshot=items=>({complete:true,checkpoint:'42',snapshotTime:new Date().toISOString(),nftrees:items,unresolved:[]});
test('project inventory excluded and tied holders share rank',()=>{const s=snapshot([nft(1,PROJECT_WALLETS[0]),nft(2,id(2)),nft(3,id(3)),nft(4,id(4)),nft(5,id(4))]);const r=rankHolders(s);assert.equal(r.excludedCount,1);assert.deepEqual(r.holders.map(h=>[h.rank,h.count]),[[1,2],[2,1],[2,1]]);assert.equal(r.holders[1].owner,id(2));});
test('partial, duplicate and unverified snapshots cannot replace a ranking',()=>{assert.throws(()=>rankHolders({...snapshot([]),complete:false}));assert.throws(()=>rankHolders(snapshot([nft(1,id(2)),nft(1,id(2))])));assert.throws(()=>rankHolders(snapshot([{...nft(1,id(2)),confidence:'unverified'}])));});
test('unresolved custody remains explicit and never contributes to counts',()=>{const r=rankHolders({...snapshot([nft(1,id(2))]),unresolved:[{nftreeObjectId:id(3)}]});assert.equal(r.unresolvedCount,1);assert.equal(r.holders[0].count,1);assert.equal(r.totalNFTrees,2);});
test('only ten rows published with deterministic ordering',()=>{const r=rankHolders(snapshot(Array.from({length:12},(_,i)=>nft(i+1,id(i+30)))));assert.equal(r.totalHolders,12);assert.equal(r.holders.length,10);assert(r.holders.every(h=>h.rank===1));});
import {readAutomaticHolderSnapshot,SUI_MAINNET_CHAIN_IDENTIFIER} from '../scripts/holders/ownership.mjs';
import {NFTREE_TYPE} from '../netlify/functions/grove-core.mjs';
test('scanner rejects a wrong network and incomplete GraphQL data',async()=>{
 const original=globalThis.fetch;
 try {
  globalThis.fetch=async()=>new Response(JSON.stringify({data:{chainIdentifier:'wrong'}}));
  await assert.rejects(readAutomaticHolderSnapshot({nftreeType:NFTREE_TYPE}),/not the Sui mainnet/);
  globalThis.fetch=async()=>new Response(JSON.stringify({data:{chainIdentifier:SUI_MAINNET_CHAIN_IDENTIFIER},errors:[{message:'Partial data'}]}));
  await assert.rejects(readAutomaticHolderSnapshot({nftreeType:NFTREE_TYPE}),/Partial data/);
 }finally{globalThis.fetch=original;}
});
test('scanner requires complete pinned pagination and refuses repeated objects',async()=>{
 const original=globalThis.fetch;let calls=0;
 try {
  globalThis.fetch=async()=>{
   calls++;
   return new Response(JSON.stringify({data:calls===1?{chainIdentifier:SUI_MAINNET_CHAIN_IDENTIFIER,serviceConfig:{maxPageSize:50,availableRange:{first:{sequenceNumber:1},last:{sequenceNumber:42,timestamp:new Date().toISOString(),digest:'checkpoint'}}}}:{checkpoint:{sequenceNumber:42,query:{objects:{nodes:[{address:id(1),version:1,digest:'object',owner:{__typename:'AddressOwner',address:{address:id(2)}},asMoveObject:{contents:{type:{repr:NFTREE_TYPE}}}}],pageInfo:{hasNextPage:true,endCursor:'repeated'}}}}}}));
  };
  await assert.rejects(readAutomaticHolderSnapshot({nftreeType:NFTREE_TYPE}),/repeated object/);assert.equal(calls,3);
 }finally{globalThis.fetch=original;}
});
import {holderName} from '../scripts/holders/names.mjs';
test('SuiNS recognition requires reverse and forward ownership to agree',async()=>{
 const client={defaultNameServiceName:async()=>({data:{name:'collector.sui'}}),resolveNameServiceAddress:async()=>({address:id(2)})};
 assert.equal((await holderName(client,id(2))).suinsName,'collector.sui');
 assert.equal((await holderName(client,id(3))).suinsName,null);
 assert.equal((await holderName({defaultNameServiceName:async()=>{throw Error('Service offline');}},id(2))).nameStatus,'unavailable');
 assert.equal((await holderName({defaultNameServiceName:async()=>({data:{name:null}})},id(2))).nameStatus,'none');
});
