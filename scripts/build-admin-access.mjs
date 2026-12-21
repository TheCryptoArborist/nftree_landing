import {build} from 'vite';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {projectAdmin} from '../public/marketplace/payout-proof.js';
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';

await build({configFile:false,publicDir:false,build:{
  emptyOutDir:false,outDir:'public/admin-check',
  lib:{entry:'src/admin-access.js',formats:['iife'],name:'AdminCheck',fileName:()=> 'login.js'}
}});
if(process.env.CONTEXT==='production' && process.env.URL?.replace(/\/$/,'')==='https://nftree.net'){
  const source=await readFile('public/admin-check/login.js','utf8');
  const page=await readFile('public/admin-check/index.html','utf8');
  assert.match(page,/id="showReview">Market setup/);
  assert.doesNotMatch(page,/signRelease|submitRelease/);
  const digest='CkKpztuRFSiczx6KwrFJhPrRBJ9d1vq2VEG4f5sT8JKb';
  assert.ok(source.includes(digest));
  assert.ok(source.includes('5c32dba6ab90d1bb23903e66e4c2c0500be5ba41c4ddfbe1c0baa9362451e59b'));
  assert.ok(source.includes('DLM3q9TYkd35nwnHDGth4GeG5w4vpTvynynz5QzpSUK5'));
  assert.ok(source.includes('confirm_payout'));
  assert.ok(source.includes('Rehearse confirmation'));
  assert.match(page,/access\.js\?v=11/);
  assert.doesNotMatch(source,/mutation Publish|window\.mock/);
  for(const file of ['admin-access','sole-review']){
    const code=await readFile('src/'+file+'.js','utf8');
    assert.doesNotMatch(code,/signAndExecuteTransaction|executeTransaction|signTransaction\s*\(|prepareSigning|broadcast|submitOnce|\bmutation\b/);
  }
  const origin='https://admin.nftree.net';
  const key=Ed25519Keypair.generate();
  const other=key.getPublicKey().toSuiAddress();
  const admin={address:projectAdmin,chains:['sui:mainnet']};
  const user={...admin,address:other};
  function run(url,bundle=source){
    const controls={};
    let changed,shared=[user],signs=0;
    const wallet={name:'Slush fixture',accounts:[],features:{
      'standard:connect':{connect:async()=>({accounts:shared})},
      'standard:events':{on:(_,cb)=>{changed=cb;return ()=>{changed=null}}},
      'sui:signPersonalMessage':{signPersonalMessage:async({account,message})=>{
        signs++;
        const body=new TextDecoder().decode(message);
        assert.ok(body.includes(origin)&&body.includes(account.address)&&body.includes('Read-only'));
        return key.signPersonalMessage(message);
      }}
    }};
    const win=new EventTarget();
    win.top=win;
    win.addEventListener('wallet-standard:app-ready',e=>e.detail.register(wallet));
    const doc={getElementById:id=>controls[id]??={selectedIndex:0,focus(){},replaceChildren(){}}};
    // Execute only the locally compiled client. No browser, secrets or network required.
    new Function('window','document','location','Option',bundle)(win,doc,{origin:url},class {});
    return {controls,share:list=>{shared=list;changed?.({accounts:list})},signs:()=>signs};
  }
  assert.equal(run('https://nftree.net').controls.connect,undefined);
  const app=run(origin), c=app.controls;
  await c.connect.onclick();
  assert.match(c.status.textContent,/not shared/);
  assert.equal(app.signs(),0);
  app.share([user,admin]);
  await c.connect.onclick();
  assert.equal(c.verify.hidden,false);
  app.share([user]);
  assert.equal(c.verify.hidden,true);
  assert.equal(c.adminTools.hidden,true);
  app.share([admin]);
  await c.connect.onclick();
  await c.verify.onclick();
  assert.equal(app.signs(),1);
  assert.match(c.status.textContent,/unverifiable/);
  assert.equal(c.adminTools.hidden,true);
  c.showReview.onclick({preventDefault(){}});
  assert.equal(c.deployment.hidden,true);
  // Test a valid proof with a disposable key only in memory. Never write this variant.
  assert.ok(source.includes(projectAdmin));
  const demo=run(origin,source.replaceAll(projectAdmin,other));
  await demo.controls.connect.onclick();
  await demo.controls.verify.onclick();
  assert.match(demo.controls.status.textContent,/verified/);
  assert.equal(demo.controls.adminTools.hidden,false);
  demo.controls.showReview.onclick({preventDefault(){}});
  assert.equal(demo.controls.deployment.hidden,false);
  assert.equal(demo.controls.owner.textContent,other);
  assert.equal(demo.controls.signRelease,undefined);
  assert.equal(demo.controls.submitRelease,undefined);
  assert.equal(demo.controls.estimate.disabled,false);
  assert.equal(demo.signs(),1);
  demo.controls.lock.onclick();
  assert.equal(demo.controls.deployment.hidden,true);
  assert.equal(demo.controls.cost.textContent,'—');
  assert.equal(demo.controls.adminTools.hidden,true);
  assert.equal(demo.controls.verify.hidden,true);
  console.log('Admin access checks passed on the NFTree.net production builder');
}

// Only these static resources are served under the admin host's asset routes.
const {mkdir,copyFile,writeFile} = await import('node:fs/promises');
const root = 'public/marketplace/isolated/';
await build({configFile:false,publicDir:false,build:{
  emptyOutDir:false,outDir:root+'marketplace/admin',
  lib:{entry:'src/inventory-preview.js',formats:['es'],fileName:()=> 'inventory-preview.js'}
}});
// One sign-only wallet action and one explicit listing submission.
const pilotBundle=await readFile(root+'marketplace/admin/inventory-preview.js','utf8');
for(const term of ['::dual::deposit','Simulate approval + listing','Review #2501 for signing','sui:signTransaction','Submit listing','mutation ListOriginal','Verify a #2501 listing receipt'])
  assert.ok(pilotBundle.includes(term));
assert.equal((pilotBundle.match(/mutation /g)||[]).length,1);
assert.equal((pilotBundle.match(/{executeTransaction\(/g)||[]).length,1);
assert.doesNotMatch(pilotBundle,/sui:signAndExecute|[.]signAndExecute|::buy|::request_open|::open|::reprice|::cancel|standard:disconnect/);
assert.doesNotMatch(await readFile('src/inventory-window.js','utf8'),/signAndExecute|[.]executeTransaction|::open|::buy|::cancel/);
const inventorySource=await readFile('src/inventory-preview.js','utf8');
assert.doesNotMatch(inventorySource,/signTransaction|signAndExecute|executeTransaction|mutation |request_open|::buy|standard:disconnect/);
assert.match(inventorySource,/checksEnabled:true/);
assert.match(inventorySource,/state.paused===true && state.consents===15/);
for (const dir of ['assets','marketplace/admin','marketplace/payouts','marketplace/settlements']) await mkdir(root+dir,{recursive:true});
for (const file of [
  'assets/nftree-admin-registry.js','assets/thickquidity-token-logo.jpg',
  'marketplace/admin-report.js','marketplace/payout-proof.js','marketplace/pool-read.js',
  'marketplace/payouts/payouts.css','marketplace/payouts/payouts.js','marketplace/payouts/shared-accounts.js',
  'marketplace/settlements/manual-review.js','marketplace/settlements/distributions.js','marketplace/settlements/ledger.css','marketplace/settlements/ledger.js',
  'marketplace/enrollment-message.js','marketplace/paused-listing.js','marketplace/protocol.js','marketplace/allocation.js','marketplace/market.css',
  ...['admin.css','admin.js','enrollment.js','session.js','model.js','pilot.js','wallet-pilot.js','draft-import.js'].map(f=>'marketplace/admin/'+f)
]) await copyFile('public/'+file,root+file);
for(const tool of ['admin','settlements','payouts']){
const page = (await readFile('public/marketplace/'+tool+'/index.html','utf8'))
  .replace(/<p id="help" hidden>.*<\/p>/,'<p id="help" hidden>Share @thickquidity ending in 45C4 with admin.nftree.net only. Keep 35D6 connected at nftree.net.</p>')
  .replace("Share the project address with NFTree.net","Share only the project address with admin.nftree.net")
  .replace(/<a href="\/(?!marketplace\/(?:payouts|settlements)\/)/g,'<a href="https://nftree.net/')
  .replace('Account shared with NFTree.net','Account shared with admin.nftree.net')
  .replace('Verify your address with a personal message. No gas or payment is required. This does not activate sales.', 'Verify wallet control for this session only. No new verification dates are saved. Payments are disabled.')
  .replace('https://nftree.net/" class="brand"','/" class="brand"')
  .replace('<head>',`<head>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self'${tool==='admin'?' https://graphql.mainnet.sui.io':''}; base-uri 'none'; form-action 'none'">`);
assert.ok(page.includes('href="../admin/"')||tool==='admin');
await writeFile(root+'marketplace/'+tool+'/index.html',page);
}
if (process.env.CONTEXT==='production' && process.env.URL?.replace(/\/$/,'')==='https://nftree.net')
  await Promise.all([import('./admin-inventory-checks.mjs'),import('./admin-report-checks.mjs')]);

// Standalone message check, shared through the existing isolated admin rewrite.
await build({configFile:false,publicDir:false,build:{
  emptyOutDir:false,outDir:'public/marketplace',
  lib:{entry:'src/rehearsal.js',formats:['iife'],name:'NFTreeRehearsal',fileName:()=> 'rehearsal.js'}
}});
await writeFile('public/marketplace/rehearsal.css',(await readFile('public/admin-check/login.css','utf8'))+
  'pre{white-space:pre-wrap;overflow-wrap:anywhere;color:#effaff}#lock{background:transparent;color:#58efd0}');
for(const ext of ['html','js','css']){
  const file='marketplace/rehearsal.'+ext;
  await copyFile('public/'+file,root+file);
}

// Expose the separate, time-limited payout bundle through the existing admin asset route.
await build({configFile:false,publicDir:false,build:{
  emptyOutDir:false,outDir:root+'marketplace',
  lib:{entry:'src/payout-rehearsal.js',formats:['iife'],name:'PayoutReview',fileName:()=> 'confirm.js'}
}});
const rehearsal=await readFile(root+'marketplace/confirm.js','utf8');
assert.ok(rehearsal.includes('confirm_payout'));
assert.match(rehearsal,/mutation ConfirmPayout/);
assert.match(rehearsal,/2026-12-22T05:40:00Z/);
assert.match(rehearsal,/sui:signTransaction/);
assert.doesNotMatch(rehearsal,/standard:disconnect|mutation Publish|request_open|mock lost response/);
for(const file of ['payout-controls','payout-rehearsal','payout-release']){
  assert.doesNotMatch(await readFile('src/'+file+'.js','utf8'),/signAndExecuteTransaction|standard:disconnect|request_open/);
}
