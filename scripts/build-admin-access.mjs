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
    const doc={getElementById:id=>controls[id]??={selectedIndex:0,replaceChildren(){}}};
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
  app.share([admin]);
  await c.connect.onclick();
  await c.verify.onclick();
  assert.equal(app.signs(),1);
  assert.match(c.status.textContent,/unverifiable/);
  // Test a valid proof with a disposable key only in memory. Never write this variant.
  assert.ok(source.includes(projectAdmin));
  const demo=run(origin,source.replaceAll(projectAdmin,other));
  await demo.controls.connect.onclick();
  await demo.controls.verify.onclick();
  assert.match(demo.controls.status.textContent,/verified/);
  demo.controls.lock.onclick();
  assert.equal(demo.controls.verify.hidden,true);
  console.log('Admin access checks passed on the NFTree.net production builder');
}
