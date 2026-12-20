import {execFileSync} from "node:child_process";
import assert from 'node:assert/strict';
import {admin,message} from '../public/marketplace/admin/model.js';
import {mergeDrafts} from '../public/marketplace/admin/draft-import.js';
import handler from '../netlify/functions/nftree-inventory-review.mjs';

for (const file of ["admin","session","pilot","draft-import","model"])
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
