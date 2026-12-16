import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {readFile,readdir} from 'node:fs/promises';
import {bcs} from '@mysten/sui/bcs';
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
import pg from 'pg';
import {waddler} from 'waddler/node-postgres';

const dir=process.env.NFTREE_CHECKOUT_FIXTURE;
assert.ok(dir===process.cwd() && /^\/tmp\/nftree-orders-[\w-]+$/.test(dir));
const pool=new pg.Pool({host:dir,user:'fixture',database:'postgres',port:5432,ssl:false,max:8,
  connectionTimeoutMillis:5000,statement_timeout:8000});
const sql=waddler({client:pool});
const key=()=>Ed25519Keypair.generate();
const id=()=> '0x'+randomBytes(32).toString('hex');
const pub=k=>Buffer.from(k.getPublicKey().toRawBytes()).toString('hex');
const sign=async (k,text)=>(await k.signPersonalMessage(new TextEncoder().encode(text))).signature;
const a=key(), b=key(), ref=key(), buyer=key(), direct=key();
const listings=Array.from({length:6},(_,i)=>({item:id(),listing:id(),fixed:i===0,evidenceHash:id().slice(2)}));
const config={chainIdentifier:'synthetic-only',packageId:id(),marketId:id(),generation:'1',
  publicKey:pub(a),verifier:pub(b),listings};
const type=config.packageId+'::primary::';
const {NFTREE_TYPE}=await import('./netlify/functions/grove-core.mjs');
const {proofText,orderConsent}=await import('./public/marketplace/protocol.js');
const shared={Shared:{initialSharedVersion:'1'}};
const market={objectId:config.marketId,type:type+'Market',owner:shared,json:{paused:false,confirmed:15,
  authority:[...a.getPublicKey().toRawBytes()],verifier:[...b.getPublicKey().toRawBytes()],generation:'1'}};
const objects=listings.map((o,i)=>({objectId:o.listing,type:type+'Listing<'+NFTREE_TYPE+'>',owner:shared,
  json:{item:{id:o.item,number:i+1},fixed:o.fixed,revision:'0',evidence:'0x'+o.evidenceHash,
    price:o.fixed?'25000000000':'42000000000'}}));
const txs=new Map();
const client={network:'mainnet',getChainIdentifier:async()=>({chainIdentifier:config.chainIdentifier}),
  getObjects:async()=>({objects:[market,...objects]}),getTransaction:async({digest})=>({Transaction:txs.get(digest)})};
globalThis.fixture={config,client,db:{sql,pool}};
const checkout=await import('./marketplace/checkout.mjs');
const {default:partners}=await import('./netlify/functions/nftree-partners.mjs');
const origin='https://nftree.net';
const api=async (body,status=200)=>{
  const response=await partners(new Request(origin+'/.netlify/functions/nftree-partners',{
    method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),{ip:'fixture'});
  const value=await response.json();
  assert.equal(response.status,status,body.action+' '+(value.error??''));
  return value;
};
async function signed(walletKey,purpose,fields={}){
  const wallet=walletKey.toSuiAddress();
  const c=await api({action:'challenge',wallet,purpose,...fields});
  const verify={action:'verify',wallet,nonce:c.nonce,signature:await sign(walletKey,proofText(c))};
  const data=await api(verify);
  return {verify,data};
}
const review=async(k,i)=>(await signed(k,'review',{selection:(await checkout.catalog(client))[i]})).data.order;
const signer=k=>async nonce=>k.sign(await checkout.authorizedBytes(pool,client,nonce));
const issue=(order,proof,x=signer(a),y=signer(b))=>
  checkout.issueReviewedOrder(pool,client,order.nonce,proof,x,y);
const count=async()=>Number((await pool.query('SELECT count(*) FROM nftree_referral_commissions')).rows[0].count);
const checks=[];
const pass=name=>{checks.push(name); console.log('PASS',name)};

// Independent wire layouts reflecting the Move Sale and Payout field order.
const saleLayout=bcs.tuple([bcs.Address,bcs.u64(),bcs.Address,bcs.u64(),bcs.u64(),bcs.Address,
  bcs.Address,bcs.Address,bcs.u64(),bcs.bool(),bcs.option(bcs.Address),bcs.u64(),bcs.u64(),bcs.u64(),bcs.u64()]);
const payoutLayout=bcs.tuple([bcs.Address,bcs.Address,bcs.u64(),bcs.u8()]);
async function evidence(order){
  const {rows:[row]}=await pool.query('SELECT * FROM nftree_primary_orders WHERE nonce=$1',[order.nonce]);
  const split=order.recipient ? ['1000000000','20000000000','1250000000','1375000000'] :
    ['0','33600000000','2100000000','3150000000'];
  const events=order.legs.map(x=>({eventType:type+'Payout',
    bcs:payoutLayout.serialize([order.listing,x.address,x.amount,x.leg]).toBytes()}));
  events.push({eventType:type+'Sale',bcs:saleLayout.serialize(['0x'+order.nonce,row.issued_ms,
    order.market,order.generation,order.revision,order.listing,order.id,order.buyer,order.price,
    order.fixed,order.recipient,...split]).toBytes()});
  const digest=id(),index=events.length-1;
  const tx={digest,status:{success:true},events,effects:{changedObjects:[
    {objectId:order.id,outputOwner:{AddressOwner:order.buyer}}]}};
  txs.set(digest,tx);
  return {tx,row,reconcile:()=>checkout.reconcile(sql,client,digest,index)};
}
try {
  const path='netlify/database/migrations/';
  const migrations=(await readdir(path)).filter(x=>x.endsWith('.sql')).sort();
  assert.equal(migrations.length,4);
  for (const file of migrations) await pool.query(await readFile(path+file,'utf8'));
  assert.equal((await pool.query('SELECT inet_server_addr() AS ip')).rows[0].ip,null);
  pass('Disposable PostgreSQL migrations on private socket');
  {
    const many=Array.from({length:209},()=>({...listings[0],listing:id(),item:id()}));
    const rows=new Map(many.map(o=>[o.listing,{...objects[0],objectId:o.listing,
      json:{...objects[0].json,item:{id:o.item}}}]));
    const sizes=[];
    let stale=false;
    const paged={...client,getObjects:async({objectIds:[pin,...ids]})=>{
      assert.equal(pin,config.marketId);
      sizes.push(ids.length);
      const current=stale && ids.includes(many.at(-1).listing)
        ? {...market,json:{...market.json,generation:'2'}} : market;
      return {objects:[current,...ids.map(x=>rows.get(x))]};
    }};
    const read=listings=>checkout.inventory(paged,{...config,listings});
    assert.deepEqual((await read(many)).map(x=>x.id),many.map(x=>x.item));
    assert.deepEqual(sizes,[49,49,49,49,13]);
    pass('209 synthetic offers read in bounded pages');
    await assert.rejects(read([...many,{...many[0],listing:id()}]),/Invalid manifest/);
    pass('Duplicate original across pages rejected');
    stale=true;
    await assert.rejects(read(many),/Market unavailable/);
    pass('Changed generation on last page blocks entire result');
  }
  const registered=await signed(ref,'register');
  const {code}=registered.data.affiliate;
  await api(registered.verify,409);
  await api({action:'challenge',purpose:'confirm',code,wallet:ref.toSuiAddress()},400);
  pass('Registration, replay and self-referral protection');
  const confirmed=await signed(buyer,'confirm',{code});
  assert.equal(confirmed.data.binding.recipient,ref.toSuiAddress());
  const order=await review(buyer,0);
  assert.equal(order.code,code);
  assert.equal(order.legs.find(x=>x.leg===2).amount,'1000000000');
  assert.equal(await count(),0);
  pass('Referred review for 25 SUI with zero accrued earnings');
  const consent=await sign(buyer,orderConsent(order));
  await assert.rejects(issue(order,confirmed.verify.signature),/Buyer consent/);
  await assert.rejects(issue(order,await sign(direct,orderConsent(order))),/Buyer consent/);
  pass('Wrong purpose and wrong wallet cannot authorize orders');
  market.json.paused=true;
  await assert.rejects(issue(order,consent),/Market unavailable/);
  market.json.paused=false;
  market.json.verifier=market.json.authority;
  await assert.rejects(issue(order,consent),/Market unavailable/);
  market.json.verifier=[...b.getPublicKey().toRawBytes()];
  pass('Paused market and substituted key rejected');
  const stale=await review(direct,1);
  objects[1].json.revision='1';
  await assert.rejects(issue(stale,await sign(direct,orderConsent(stale))),/Listing unavailable/);
  pass('Stale listing rejected');
  const changed=key(),prior=await review(changed,2);
  await signed(changed,'confirm',{code});
  await assert.rejects(issue(prior,await sign(changed,orderConsent(prior))),/Review changed/);
  pass('New referral requires fresh buyer consent');
  const dual=key(),bad=await review(dual,3);
  await assert.rejects(issue(bad,await sign(dual,orderConsent(bad)),signer(a),signer(a)),/Unauthorized order/);
  pass('Two copies of one signer rejected');
  const fault=key(),broken=await review(fault,4);
  const brokenProof=await sign(fault,orderConsent(broken));
  await assert.rejects(issue(broken,brokenProof,async()=>{throw Error('signer offline')},signer(b)),/signer offline/);
  await assert.rejects(issue(broken,brokenProof),/Duplicate or overlapping/);
  pass('Signer outage cannot silently retry or credit commissions');
  const concurrent=await Promise.allSettled([issue(order,consent),issue(order,consent)]);
  assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
  assert.match(concurrent.find(x=>x.status==='rejected').reason.message,/Duplicate or overlapping/);
  const txDraft=concurrent.find(x=>x.status==='fulfilled').value;
  assert.equal(txDraft.sender,order.buyer);
  assert.equal(txDraft.commands[1].MoveCall.function,'buy');
  pass('Concurrent issuance creates a single unsigned draft');
  const ordinary=await review(direct,1);
  assert.equal(ordinary.recipient,null);
  assert.equal(ordinary.legs.length,4);
  await issue(ordinary,await sign(direct,orderConsent(ordinary)));
  await assert.rejects(pool.query("INSERT INTO nftree_attribution(network,buyer,code,expires_at) VALUES ('sui:mainnet',$1,$2,now()+interval '1 day')",
    [ordinary.buyer,code]),{code:'P0409'});
  pass('Direct order for 42 SUI and reservation protection');
  const {tx,row,reconcile}=await evidence(order);
  const updateSignature=s=>pool.query('UPDATE nftree_primary_orders SET counter_signature=$1 WHERE nonce=$2',[s,order.nonce]);
  await updateSignature(row.signature);
  await assert.rejects(reconcile(),/Invalid settlement authorization/);
  await updateSignature(row.counter_signature);
  pass('Tampered settlement signature rejected');
  tx.status.success=false;
  await assert.rejects(reconcile(),/Sale not finalized/);
  tx.status.success=true;
  tx.effects.changedObjects[0].outputOwner.AddressOwner=id();
  await assert.rejects(reconcile(),/delivery mismatch/);
  tx.effects.changedObjects[0].outputOwner.AddressOwner=order.buyer;
  pass('Failed sale and wrong NFT recipient rejected');
  const first=tx.events[0];
  tx.events[0]=tx.events[1];
  await assert.rejects(reconcile(),/Payout mismatch/);
  tx.events[0]=first;
  assert.equal(await count(),0);
  pass('Duplicate payout leg rejected before any credit');
  await Promise.all([reconcile(),reconcile()]);
  assert.equal(await count(),1);
  const conflict=await evidence(order);
  await assert.rejects(conflict.reconcile(),/Conflicting receipt/);
  pass('Concurrent receipt replay credited once and conflicting digest blocked');
  await (await evidence(ordinary)).reconcile();
  assert.equal(await count(),1);
  assert.equal((await pool.query('SELECT count(*) AS n FROM nftree_primary_receipts')).rows[0].n,'2');
  pass('Unreferred purchase creates receipt without commission');
  const dashboard=(await signed(ref,'dashboard')).data;
  assert.deepEqual(dashboard.earnings,[{network:'sui:mainnet',asset:'0x2::sui::SUI',decimals:9,amount_atomic:'1000000000'}]);
  pass('Signed dashboard reports exactly one simulated SUI');
  assert.equal(checks.length,20);
  console.log('NFTree.net checkout suite complete',checks.length);
} finally {await pool.end()}
