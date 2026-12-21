import {release} from './inventory-release.js';
import {bcs} from '@mysten/sui/bcs';
import {fromBase64} from '@mysten/sui/utils';
import {Transaction,TransactionDataBuilder} from '@mysten/sui/transactions';
import {admin,priceMist,sui} from '../public/marketplace/admin/model.js';
import {allocation} from '../public/marketplace/allocation.js';

const market='0x161a421c6a2a1abde5ebde045c9f9c57c7b63dcc715b36e9f7cf311485b6798d';
const pkg='0x32dbc1d663ebe44154a11109c10a906ffd4c27e07137ff70d515a7280a635db3';
const chain='4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S';
const collection='0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
const pilot = [
  {"id": "0xd9e8d79508193e4a1836171c40ca9a601a15101047fe5b1d041e3ed82d493f3e", "number": "2501", "rarity": "Common", "suggested": "25", "digest": "5XpkqnTpFxdNysQgDcRzJwc1o1HranRczVL8FNZkWBoG", "mint": "GcfshVT3bQXHvnR9vsofLAMt6JoxhjVToT4uCyRaXakG"},
  {"id": "0xd963f2245cdc5266a4298810f4b8400f7f32aa25754877a3a8d4066a1f7a3c32", "number": "2500", "rarity": "Rare", "suggested": "30", "digest": "5ucAQSniwTX939vjnbzogXPjPGesbp5g7L5Jd2UUkMCX", "mint": "FCndHaea1JCY9xEPnKfFPY7UmK94tNynt2fA1uZjNDqJ"},
  {"id": "0xbadc064217faf355158fc175d2a21879727c1decd4f310894baec3ae85982632", "number": "2506", "rarity": "Epic", "suggested": "40", "digest": "HRVeaadQmkztGDZoNMtxAjx5MRzWVKzaDa5BiULkWCmb", "mint": "Hx33PQKpnUV8ZV6rBuBDiNDNYUFQYxZ1yjF9Y6zjowWX"},
];
const check = ok => { if (!ok) throw Error('Review blocked'); };
async function query(query,variables,signal) {
  const response=await fetch('https://graphql.mainnet.sui.io/graphql',{
    method:'POST',credentials:'omit',redirect:'error',cache:'no-store',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({query,variables}),
    signal:AbortSignal.any([signal,AbortSignal.timeout(18000)])
  });
  check(response.ok);
  const result=await response.json();
  check(!result.errors && result.data);
  return result.data;
}
const snapshot = `query InventorySnapshot($id:SuiAddress!,$market:SuiAddress!,$admin:SuiAddress!){
 chainIdentifier epoch{epochId referenceGasPrice}
 address(address:$admin){objects(first:50,filter:{type:"0x2::coin::Coin<0x2::sui::SUI>"}){nodes{address version digest contents{bcs}}}}
 checkpoint{sequenceNumber timestamp query{
  market:object(address:$market){previousTransaction{digest} asMoveObject{contents{type{repr} json}}}
  nft:object(address:$id){address version digest owner{...on AddressOwner{address{address}}}
   asMoveObject{contents{type{repr} json}} previousTransaction{digest effects{status}}}
 }}
}`;
const fields = `status effectsBcs events(first:3){nodes{contents{json type{repr}}}}
 objectChanges(first:6){pageInfo{hasNextPage} nodes{address outputState{asMoveObject{contents{type{repr} json}}}}}`;
const simulate = `query InventorySimulation($tx:JSON!){
 simulateTransaction(transaction:$tx,checksEnabled:true,doGasSelection:false){
  effects{transaction{effects{${fields}}}}
 }
}`;

const receipt = `query InventoryReceipt($digest:String!){
 chainIdentifier transaction(digest:$digest){digest transactionBcs effects{checkpoint{sequenceNumber} ${fields}}}
}`;
const budget=10000000;
const pilotPrice='25000000000';
// Only the first original can be previewed for custody. Verify the wrapped NFT,
// the admission record and every other write in the simulated effects.
function auditListing(objects,fx,tx,item,price,evidence) {
  check(item===pilot[0] && price===pilotPrice && objects.length===5);
  const changed=new Map(fx.changedObjects);
  const owner=id=>changed.get(id).outputState.ObjectWrite[1];
  const contents=objects.flatMap(x=>{
    if(x.address===item.id) {
      check(!x.outputState && changed.get(item.id).outputState.$kind==='NotExist' &&
        changed.get(item.id).idOperation.$kind==='None');
      return [];
    }
    const c=x.outputState.asMoveObject.contents;
    check(c.json.id===x.address);
    return [c];
  });
  check(contents.length===4 && new Set(objects.map(x=>x.address)).size===5);
  const state=contents.find(x=>x.type.repr===pkg+'::dual::Market').json;
  check(state.id===market && owner(market).Shared && state.paused===true && state.consents===15 &&
    state.generation==='1' && state.serial==='1' && state.resume_until==='0' &&
    state.admitted.size==='1' && ['plans','members','pending'].every(k=>state[k].size==='0'));
  const listing=contents.find(x=>x.type.repr===pkg+'::dual::Listing<'+collection+'>').json;
  check(listing.market===market && listing.price===price && listing.evidence===evidence &&
    listing.fixed===false && listing.revision==='1' && listing.item.id===item.id &&
    String(listing.item.number)===item.number && listing.item.rarity===item.rarity &&
    owner(listing.id).Shared && changed.get(listing.id).idOperation.$kind==='Created');
  const field=contents.find(x=>x.type.repr.endsWith('::object::ID,bool>')).json;
  check(field.name===item.id && field.value===true && owner(field.id).ObjectOwner===state.admitted.id &&
    changed.get(field.id).idOperation.$kind==='Created');
  const coin=contents.find(x=>x.type.repr.endsWith('::sui::SUI>')).json;
  check(tx.gasData.payment.length===1 && coin.id===tx.gasData.payment[0].objectId &&
    owner(coin.id).AddressOwner===admin && changed.get(coin.id).idOperation.$kind==='None');
  return listing;
}

function audit(bytes,digest,effects,item,price,evidence=null) {
  const methods=evidence?['propose','approve','deposit']:['propose','approve'];
  check(TransactionDataBuilder.getDigestFromBytes(bytes)===digest);
  const tx=bcs.TransactionData.parse(bytes).V1;
  const calls=tx.kind.ProgrammableTransaction.commands;
  check(tx.sender===admin && tx.gasData.owner===admin && BigInt(tx.gasData.budget)<=BigInt(budget) &&
    calls.length===methods.length && calls.every(({MoveCall:c},i)=>c?.package===pkg && c.module==='dual' &&
      c.function===methods[i] && (i===2?c.typeArguments.length===1 && c.typeArguments[0]===collection:c.typeArguments.length===0)));
  const fx=bcs.TransactionEffects.parse(fromBase64(effects.effectsBcs)).V2;
  check(fx.status.$kind==='Success' && fx.transactionDigest===digest && effects.status==='SUCCESS' &&
    effects.events.nodes.length===2 && !effects.objectChanges.pageInfo.hasNextPage);
  effects.events.nodes.forEach(({contents},index)=>{
    const e=contents.json;
    check(contents.type.repr===pkg+'::dual::Decision' && e.market===market && e.original===item.id &&
      e.price===price && e.revision==='0' && e.serial==='1' && e.approved===(index===1));
  });
  const objects=effects.objectChanges.nodes;
  check(objects.length===fx.changedObjects.length && objects.length===(evidence?5:3) &&
    objects.every(x=>fx.changedObjects.some(([id])=>id===x.address)));
  const gas=fx.gasUsed;
  const net=BigInt(gas.computationCost)+BigInt(gas.storageCost)-BigInt(gas.storageRebate);
  check(net>=0n && net<=BigInt(tx.gasData.budget));
  if(evidence)return {gas:sui(String(net)),digest,listing:auditListing(objects,fx,tx,item,price,evidence)};
  const outputs=objects.map(x=>x.outputState.asMoveObject.contents);
  const state=outputs.find(x=>x.type.repr===pkg+'::dual::Market').json;
  check(state.id===market && state.paused===true && state.consents===15 &&
    state.generation==='1' && state.serial==='1' && state.plans.size==='1' &&
    state.resume_until==='0' && ['admitted','members','pending'].every(k=>state[k].size==='0'));
  const field=outputs.find(x=>x.type.repr.endsWith(','+pkg+'::dual::Plan>')).json;
  const plan=field.value;
  check(field.name===item.id && plan.approved===true && plan.fixed===false &&
    plan.generation==='1' && plan.serial==='1' && plan.revision==='0' && plan.price===price);
  return {gas:sui(String(net)),digest,plan};
}

async function recorded(shared,checkpoint,item,price,signal) {
  check(item===pilot[0] && price===pilotPrice);
  const digest=shared.previousTransaction.digest;
  const data=await query(receipt,{digest},signal);
  const tx=data.transaction;
  check(data.chainIdentifier===chain && tx.digest===digest &&
    BigInt(tx.effects.checkpoint.sequenceNumber)<=BigInt(checkpoint.sequenceNumber));
  const result=audit(fromBase64(tx.transactionBcs),digest,tx.effects,item,price);
  const expired=BigInt(result.plan.expiry)<=BigInt(Date.parse(checkpoint.timestamp));
  return {...result,expired,recorded:true,cp:checkpoint.sequenceNumber};
}

// Look up the exact receipt and require the listing to remain in shared custody
// at a checkpoint no earlier than the receipt. Recovery is read-only.
const custodyQuery=`query InventoryCustody($market:SuiAddress!,$listing:SuiAddress!){
 chainIdentifier checkpoint{sequenceNumber timestamp query{
  market:object(address:$market){owner{__typename} asMoveObject{contents{type{repr} json}}}
  listing:object(address:$listing){owner{__typename} previousTransaction{digest} asMoveObject{contents{type{repr} json}}}
 }}
}`;
async function verifyListing(digest,signal,expected=null) {
  check(/^[1-9A-HJ-NP-Za-km-z]{43,44}$/.test(digest));
  const data=await query(receipt,{digest},signal);
  const tx=data.transaction, fx=tx.effects;
  check(data.chainIdentifier===chain && tx.digest===digest && (!expected || tx.transactionBcs===expected));
  const evidence=fx.objectChanges.nodes.find(x=>x.outputState?.asMoveObject?.contents.type.repr===
    pkg+'::dual::Listing<'+collection+'>').outputState.asMoveObject.contents.json.evidence;
  check(/^0x[0-9a-f]{64}$/.test(evidence));
  const result=audit(fromBase64(tx.transactionBcs),digest,fx,pilot[0],pilotPrice,evidence);
  const live=await query(custodyQuery,{market,listing:result.listing.id},signal);
  const cp=live.checkpoint, {market:m,listing:l}=cp.query;
  check(live.chainIdentifier===chain && BigInt(cp.sequenceNumber)>=BigInt(fx.checkpoint.sequenceNumber) &&
    Math.abs(Date.parse(cp.timestamp)-Date.now())<60000 && m.owner.__typename==='Shared' &&
    l.owner.__typename==='Shared' && l.previousTransaction.digest===digest &&
    m.asMoveObject.contents.type.repr===pkg+'::dual::Market' &&
    l.asMoveObject.contents.type.repr===pkg+'::dual::Listing<'+collection+'>');
  const state=m.asMoveObject.contents.json, item=l.asMoveObject.contents.json;
  check(state.id===market && state.paused===true && state.consents===15 &&
    state.generation==='1' && state.serial==='1' && state.resume_until==='0' &&
    state.plans.size==='0' && state.admitted.size==='1' &&
    item.id===result.listing.id && item.market===market && item.item.id===pilot[0].id &&
    item.price===pilotPrice && item.fixed===false && item.revision==='1' && item.evidence===evidence);
  return {...result,recorded:true,cp:cp.sequenceNumber};
}

async function rehearse(item,price,signal,readOnly=false,prior=null,combine=false) {
  if(combine)check(!readOnly && item===pilot[0] && price===pilotPrice);
  const data=await query(snapshot,{id:item.id,market,admin},signal);
  const {epoch,checkpoint}=data;
  const {nft,market:shared}=checkpoint.query;
  const contents=shared.asMoveObject.contents, state=contents.json;
  check(data.chainIdentifier===chain && contents.type.repr===pkg+'::dual::Market' &&
    state.id===market && state.paused===true && state.consents===15 &&
    state.generation==='1' && state.resume_until==='0' &&
    ['admitted','members','pending'].every(k=>state[k].size==='0'));
  const asset=nft.asMoveObject.contents;
  check(nft.address===item.id && nft.owner.address.address===admin &&
    nft.digest===item.digest && nft.previousTransaction.digest===item.mint &&
    nft.previousTransaction.effects.status==='SUCCESS' && asset.type.repr===collection &&
    String(asset.json.number)===item.number && asset.json.rarity===item.rarity);
  if (!combine && state.serial==='1' && state.plans.size==='1') return recorded(shared,checkpoint,item,price,signal);
  check(state.serial==='0' && state.plans.size==='0');
  const time=Date.parse(checkpoint.timestamp);
  if(combine)check(Math.abs(Date.now()-time)<60000);
  if (prior && combine) {
    check(release?.open(time) && prior.expiry===release.closes && time>=prior.time &&
      time-prior.time<120000 && nft.version===prior.version);
    const again=await query(simulate,{tx:{bcs:{value:prior.value}}},signal);
    const checked=audit(fromBase64(prior.value),prior.digest,
      again.simulateTransaction.effects.transaction.effects,item,price,prior.hash);
    check(checked.listing.id===prior.listing.id && checked.gas===prior.gas);
    return time;
  }
  if (prior) {
    check(time>=prior.time && time<Number(prior.plan.expiry) && Math.abs(Date.now()-time)<60000);
    const again=await query(simulate,{tx:{bcs:{value:prior.value}}},signal);
    const checked=audit(fromBase64(prior.value),prior.digest,again.simulateTransaction.effects.transaction.effects,item,price);
    check(checked.gas===prior.gas && checked.plan.evidence===prior.plan.evidence &&
      checked.plan.expiry===prior.plan.expiry);
    return time;
  }
  if (readOnly) return null;
  const evidence=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(
    JSON.stringify([chain,pkg,market,checkpoint.sequenceNumber,admin,item.id,nft.version,nft.digest,item.mint,price])));
  const hash='0x'+Array.from(new Uint8Array(evidence),b=>b.toString(16).padStart(2,'0')).join('');
  const t=new Transaction();
  t.setSender(admin);
  t.setGasBudget(budget);
  t.setGasPrice(epoch.referenceGasPrice);
  const coin=data.address.objects.nodes.find(x=>{
    const bytes=Uint8Array.from(atob(x.contents.bcs),c=>c.charCodeAt(0));
    return bytes.length===40 && new DataView(bytes.buffer).getBigUint64(32,true)>=BigInt(budget);
  });
  check(coin);
  t.setGasPayment([{objectId:coin.address,version:coin.version,digest:coin.digest}]);
  t.setExpiration({ValidDuring:{minEpoch:epoch.epochId,maxEpoch:String(BigInt(epoch.epochId)+1n),
    minTimestamp:null,maxTimestamp:null,chain,nonce:crypto.getRandomValues(new Uint32Array(1))[0]}});
  const m=t.sharedObjectRef({objectId:market,initialSharedVersion:1,mutable:true});
  const id=t.pure.id(item.id);
  const expiry=combine && release?.open(time)
    ? Math.min(time+3600000,release.closes) : time+3600000;
  const terms=[t.pure.u64(0),t.pure.u64(price),t.pure.bool(false),t.pure.address(hash),
    t.pure.u64(expiry),
    t.sharedObjectRef({objectId:'0x6',initialSharedVersion:1,mutable:false})];
  // Pin the first serial. Any competing proposal changes the serial and aborts the whole transaction.
  const serial=t.pure.u64(1);
  t.moveCall({target:pkg+'::dual::propose',arguments:[m,id,...terms]});
  t.moveCall({target:pkg+'::dual::approve',arguments:[m,id,serial,...terms]});
  if(combine){
    const original=t.objectRef({objectId:item.id,version:nft.version,digest:nft.digest});
    t.moveCall({target:pkg+'::dual::deposit',typeArguments:[collection],
      arguments:[m,original,serial,terms[5]]});
  }
  const bytes=await t.build();
  const digest=TransactionDataBuilder.getDigestFromBytes(bytes);
  const value=btoa(String.fromCharCode(...bytes));
  const result=await query(simulate,{tx:{bcs:{value}}},signal);
  const effects=result.simulateTransaction.effects.transaction.effects;
  if(combine){
    const checked=audit(bytes,digest,effects,item,price,hash);
    const reviewed={gas:checked.gas,cp:checkpoint.sequenceNumber,listing:checked.listing,
      value,digest,time,expiry,hash,version:nft.version};
    return {...reviewed,recheck:s=>rehearse(item,price,s,false,reviewed,true),
      verify:s=>verifyListing(digest,s,value)};
  }
  const checked=audit(bytes,digest,effects,item,price);
  check(checked.plan.evidence===hash && checked.plan.expiry===String(expiry));
  const reviewed={...checked,time,value};
  return {...reviewed,recorded:false,cp:checkpoint.sequenceNumber,
    recheck:s=>rehearse(item,price,s,false,reviewed),
    verify:s=>rehearse(item,price,s,true)};
}

// Work only from the audited simulation. No listing exists on-chain yet.
function mountRepricing(details,add,listing,current) {
  check(!release && listing.item.id===pilot[0].id && listing.price===pilotPrice &&
    listing.market===market && listing.revision==='1' && listing.fixed===false);
  let price=listing.price, revision=1;
  const box=add(details,'fieldset');
  add(box,'legend','Rehearse repricing #2501');
  add(box,'p','Preview only. The saved draft stays at 25 SUI.');
  const summary=add(box,'p');
  const label=add(box,'label','New price in SUI');
  const next=add(label,'input');
  next.inputMode='decimal';
  next.maxLength=21;
  next.placeholder='Enter a different price';
  const output=add(box,'p');
  output.setAttribute('aria-live','polite');
  const apply=add(box,'button','Preview price change');
  apply.type='button';
  const reset=add(box,'button','Reset preview');
  reset.type='button';
  reset.className='ghost';
  function update() {
    apply.disabled=true;
    reset.disabled=revision===1;
    summary.textContent='Preview price · '+sui(price)+' SUI · Revision '+revision+
      ' · Eligible referral '+sui(allocation(price,true).referral)+' SUI';
    if(!next.value.trim()) {
      output.textContent=revision===1?'':'Earlier checkout quotes would expire.';
      return;
    }
    try {
      const value=priceMist(next.value);
      if(value===price) {
        output.textContent='Enter a different price.';
        return;
      }
      output.textContent='4% referral · '+sui(allocation(value,true).referral)+' SUI';
      apply.disabled=!current();
    } catch(error) { output.textContent=error.message; }
  }
  next.oninput=update;
  apply.onclick=()=>{
    update();
    if(apply.disabled)return;
    price=priceMist(next.value);
    revision++;
    next.value='';
    update();
  };
  reset.onclick=()=>{
    if(!current())return;
    price=listing.price;
    revision=1;
    next.value='';
    update();
  };
  update();
}

export function mount(panel,rows,drafts,save,valid,signal,wallet) {
  const add=(parent,tag,text='')=>{
    const el=document.createElement(tag);
    el.textContent=text;
    parent.append(el);
    return el;
  };
  add(panel,'small',release?'45C4 · #2501 only':'45C4 · Simulation only');
  add(panel,'p',release?'Window '+new Date(release.opens).toUTCString()+' to '+new Date(release.closes).toUTCString()+
    '. Signing authorizes a real custody transfer. Submitting costs gas. The market stays paused. Never share a signature.':
    'Signing and submission are disabled.');
  add(panel,'h2','Review inventory');
  add(panel,'p','Edit each price independently. Saving a draft only updates this browser. Check private commitments before any future approval.');
  const recovery=add(panel,'details');
  add(recovery,'summary','Verify a #2501 listing receipt');
  const lookup=add(add(recovery,'label','Public transaction digest'),'input');
  lookup.maxLength=44;
  lookup.autocomplete='off';
  const verify=add(recovery,'button','Check custody only');
  const message=add(recovery,'p');
  message.setAttribute('aria-live','polite');
  try {lookup.value=localStorage.getItem('nftree:listing:'+pilot[0].id)||'';}catch{}
  lookup.oninput=()=>{message.textContent='';};
  verify.onclick=async()=>{
    if(!valid() || signal.aborted || verify.disabled)return;
    verify.disabled=lookup.disabled=true;
    message.textContent='Checking receipt and custody…';
    try {
      const r=await verifyListing(lookup.value.trim(),signal);
      check(valid() && !signal.aborted);
      message.textContent='Verified #2501 at 25 SUI in marketplace custody. Market paused at checkpoint '+r.cp+'. Listing '+r.listing.id;
    } catch {message.textContent='Custody unverified. Do not submit again.';}
    finally {verify.disabled=lookup.disabled=false;}
  };
  const grid=add(panel,'div');
  grid.className='pilot-prices';
  for(const item of pilot) {
    const row=rows.find(x=>x.id===item.id);
    const card=add(grid,'article');
    add(card,'h3','#'+item.number+' · '+item.rarity);
    const detail=add(card,'details');
    add(detail,'summary','Original object ID');
    add(detail,'code',item.id);
    let saved=drafts[item.id];
    if (!row || row.locked || row.source!=='Wallet' || String(row.number)!==item.number ||
        row.rarity!==item.rarity || (saved && (saved.source!=='Wallet'||saved.ask!==row.ask))) {
      add(card,'p','On hold. Refresh and check wallet inventory.');
      continue;
    }
    const label=add(card,'label',saved?'Saved price in SUI':'Suggested price in SUI');
    const input=add(label,'input');
    input.inputMode='decimal';
    input.maxLength=21;
    input.value=saved?sui(saved.price):item.suggested;
    input.setAttribute('aria-label','Price for #'+item.number+' in SUI');
    const split=add(card,'p');
    const store=add(card,'button','Save draft');
    store.className='ghost';
    const simulate=add(card,'button','Simulate approval');
    const status=add(card,'p');
    status.setAttribute('role','status');
    const details=add(card,'div');
    const first=item===pilot[0];
    const combined=first ? add(card,'button','Simulate approval + listing') : null;
    if(combined){
      combined.type='button';
      card.insertBefore(combined,status);
      simulate.className='ghost';
      const notice=add(card,'p','A live listing moves #2501 into marketplace custody. Change the price in place. Cancellation returns it to 45C4 and permanently blocks relisting in this contract.');
      card.insertBefore(notice,combined);
      combined.onclick=()=>reviewPrice(false,true);
    }
    let pending,timer;
    const clear=()=>{
      clearTimeout(timer);
      if(combined)combined.disabled=true;
      pending?.abort();
      pending=null;
      status.textContent='';
      details.replaceChildren();
    };
    signal.addEventListener('abort',clear,{once:true});
    input.oninput=()=>{
      clear();
      try {
        const price=priceMist(input.value);
        const a=allocation(price,true);
        split.textContent='4% referral · '+sui(a.referral)+' SUI';
        store.disabled=saved?.price===price;
        if(combined)combined.disabled=price!==pilotPrice || saved?.price!==pilotPrice;
        simulate.disabled=false;
      } catch(error) {
        split.textContent=error.message;
        store.disabled=simulate.disabled=true;
      }
    };
    input.oninput();
    store.onclick=()=>{
      try {
        check(valid());
        const price=priceMist(input.value);
        save(row,price);
        saved={price};
        label.firstChild.textContent='Saved price in SUI';
        input.oninput();
        status.textContent='Draft saved in this browser.';
      } catch { status.textContent='Save blocked. Refresh inventory and retry.'; }
    };
    async function reviewPrice(readOnly,combine=false) {
      clear();
      const run=pending=new AbortController();
      simulate.disabled=true;
      status.textContent='Checking custody and simulating…';
      try {
        check(valid());
        const price=priceMist(input.value);
        if(combine)check(first && saved?.price===pilotPrice && price===pilotPrice);
        const result=await rehearse(item,price,run.signal,readOnly,null,combine);
        if (run.signal.aborted) return;
        check(valid() && priceMist(input.value)===price);
        if (!result) {
          status.textContent='No approval recorded. Ready to simulate.';
          return;
        }
        if(combine){
          check(result.listing && saved?.price===pilotPrice);
          status.textContent='Simulation passed · #2501 at 25 SUI · Market paused · Checkpoint '+result.cp;
          add(details,'p','Combined estimated gas · '+result.gas+' SUI');
          add(details,'p','Approval and listing simulated together. No NFT moved or gas spent.');
          const expires=Math.min(Date.now()+120000,result.time+120000,result.expiry);
          const current=()=>!run.signal.aborted && !signal.aborted && valid() && pending===run &&
            Date.now()<expires && saved?.price===pilotPrice && priceMist(input.value)===price;
          if(release?.open(result.time) && release.open(Date.now()) && result.expiry===release.closes){
            add(details,'p','45C4 · Approve and deposit #2501 at 25 SUI. The market stays paused. Gas limit 0.01 SUI.');
            add(details,'code',result.digest);
            const confirm=add(details,'button','Review #2501 for signing');
            confirm.onclick=()=>{
              confirm.disabled=true;
              if(current())release.attach({item,price,wallet,result,signal:run.signal,details,add,status,current});
            };
          } else if(!release)mountRepricing(details,add,result.listing,current);
          else add(details,'p','Outside the signing window. Simulation only.');
          timer=setTimeout(()=>{input.oninput();status.textContent='Review expired. Check any existing receipt before continuing.';},Math.max(0,expires-Date.now()));
          return;
        }
        const {cp,gas,digest,recorded}=result;
        status.textContent=(recorded?'Approval verified':'Passed')+' at '+sui(price)+' SUI · Paused · 4/4 wallets · Checkpoint '+cp+
          (recorded?(result.expired?'. Plan expired. Do not retry.':'. Do not repeat.'):'. No approval recorded.');
        add(details,'p',(recorded?'Gas paid · ':'Estimated gas · ')+gas+' SUI');
        const info=add(details,'details');
        add(info,'summary',recorded?'Verified receipt':'Unsigned transaction');
        add(info,'p','45C4 · Propose and approve #'+item.number+' only. Gas limit '+sui(String(budget))+' SUI. No deposit or sale.');
        add(info,'code',digest);
        if (!recorded && first && saved?.price===pilotPrice && price===pilotPrice) {
          const confirm=add(details,'button','Confirm review only');
          confirm.onclick=()=>{
            confirm.disabled=true;
            add(details,'p','Reviewed in this tab. Nothing signed or sent.');
          };
        }
        const deadline=Math.min(Date.now()+120000,release?.open(Date.now())?release.closes:Infinity);
        timer=setTimeout(()=>{input.oninput();status.textContent='Review expired. Check status again.';},deadline-Date.now());
      } catch {
        if (!run.signal.aborted) status.textContent='Review blocked. Check custody, existing approvals and market status. Do not resubmit.';
      } finally {
        if (!run.signal.aborted) {
          simulate.disabled=false;
          if(combined)combined.disabled=saved?.price!==pilotPrice || priceMist(input.value)!==pilotPrice;
        }
      }
    }
    simulate.onclick=()=>reviewPrice(false);
    if (first && saved?.price===pilotPrice) reviewPrice(true);
  }
  add(panel,'p','These checks use Sui simulation. No listing or NFT transfer is submitted.');
  if (!release) {
    add(panel,'button','Sign with Slush · Disabled').disabled=true;
    add(panel,'button','Submit · Disabled').disabled=true;
  }
}
