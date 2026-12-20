import {execFileSync} from "node:child_process";
import assert from 'node:assert/strict';
import {admin,message} from '../public/marketplace/admin/model.js';
import {mergeDrafts} from '../public/marketplace/admin/draft-import.js';
import handler from '../netlify/functions/nftree-inventory-review.mjs';

for (const file of ["admin","session","pilot","wallet-pilot","draft-import","model"])
  execFileSync(process.execPath,["--check","public/marketplace/isolated/marketplace/admin/"+file+".js"]);
const site='https://admin.nftree.net', home='https://nftree.net';
assert.notEqual(message(0,'nonce',site),message(0,'nonce',home));
assert.equal(message(0,'nonce'),message(0,'nonce',home));
for (const [host,origin] of [[site,home],[home,site],[site,site],[site+'.invalid',site+'.invalid']]) {
  const response=await handler(new Request(host+'/review',{method:'POST',
    headers:{origin,'content-type':'application/json'},
    body:JSON.stringify({time:Date.now(),nonce:'a'.repeat(32),signature:'invalid'})}));
  assert.equal(response.status,403);
}
const id='0x'+'a'.repeat(64);
const row={id,number:305,source:'TradePort',listing:'offer',ask:'25000000000',kiosk:'k',listedAt:'time'};
const item={original:id,number:305,source:row.source,tradePortListing:'offer',kiosk:'k',listedAt:'time',
  externalPriceMist:row.ask,proposedMist:row.ask,proposedSui:'25',status:'For review',approved:false};
const file={purpose:'Planning only',admin,items:[item]};
const saved=mergeDrafts(file,[row],{});
assert.equal(saved.added,1);
assert.equal(saved.next[id].review,false);
assert.equal(mergeDrafts(file,[row],saved.next).added,0);
for (const change of [{locked:true},{ask:'1'},{listing:'other'},{kiosk:'other'},{listedAt:'other'},{number:310}])
  assert.equal(mergeDrafts(file,[{...row,...change}],{}).added,0);
for (const change of [{approved:true},{status:'Recheck source'}])
  assert.equal(mergeDrafts({...file,items:[{...item,...change}]},[row],{}).added,0);
for (const change of [{admin:id},{items:[item,item]},{items:[{...item,proposedSui:'1'}]}])
  assert.throws(()=>mergeDrafts({...file,...change},[row],{}));
console.log('Admin inventory origin and draft checks passed');

// Offline fixtures in NFTree.net's isolated admin build. No wallet or database access.
{
  const {walletReport,walletRows} = await import('../public/marketplace/admin/wallet-pilot.js');
  const nft = {id,number:'42',nftree:true,kiosk:'',listed:false,market:{status:'wallet',priceMist:null},
    type:'0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT'};
  const now = Date.now(), history = [[id,42,'wallet']];
  const scan = {owner:admin,warnings:[],fetchedAt:new Date(now).toISOString(),items:[nft]};
  const drafts = {[id]:{price:'25000000000',ask:null,source:'Wallet',review:true}};
  const report = walletReport(history,scan,drafts,now);
  assert.equal(report.totals.withReferral.referral,'1000000000');
  assert.equal(report.totals.direct.referral,'0');
  assert.equal(report.approved,false);
  assert.equal(report.items[0].approved,false);
  for (const status of ['external','hold','sold'])
    assert.equal(walletRows([[id,42,status]],scan,now)[0].locked,true);
  for (const bad of [{owner:'wrong'},{items:[]},{warnings:['partial']},{items:[nft,nft]},
      {fetchedAt:new Date(now-180001).toISOString()},{items:[nft,{...nft,id:'0x'+'b'.repeat(64)}]},
      ...[{kiosk:'held'},{listed:true},{market:{status:'unknown'}},{type:'wrong'},{number:'45'}]
        .map(change=>({items:[{...nft,...change}]}))])
    assert.throws(()=>walletReport(history,{...scan,...bad},drafts,now));
  for (const change of [{price:'0'},{source:'TradePort'},{review:false},{listing:'stale'}])
    assert.throws(()=>walletReport(history,scan,{[id]:{...drafts[id],...change}},now));
}
