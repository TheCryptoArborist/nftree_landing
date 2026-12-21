import assert from 'node:assert/strict';
import {randomBytes,createHash} from 'node:crypto';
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
const transport=process.env.NFTREE_PRIVATE_SIGNERS==='1';
let pair;
const listings=Array.from({length:transport?8:6},(_,i)=>({item:id(),listing:id(),fixed:i===0,evidenceHash:id().slice(2)}));
const config={chainIdentifier:'synthetic-only',packageId:id(),marketId:id(),generation:'1',
  publicKey:pub(a),verifier:pub(b),listings};
const type=config.packageId+'::primary::';
const {NFTREE_TYPE}=await import('./netlify/functions/grove-core.mjs');
const {proofText,orderConsent,suiLinkSeed}=await import('./public/marketplace/protocol.js');
const shared={Shared:{initialSharedVersion:'1'}};
const market={objectId:config.marketId,type:type+'Market',owner:shared,json:{paused:false,confirmed:15,
  authority:[...a.getPublicKey().toRawBytes()],verifier:[...b.getPublicKey().toRawBytes()],generation:'1'}};
const objects=listings.map((o,i)=>({objectId:o.listing,type:type+'Listing<'+NFTREE_TYPE+'>',owner:shared,
  json:{item:{id:o.item,number:i+1},fixed:o.fixed,revision:'0',evidence:'0x'+o.evidenceHash,
    price:o.fixed?'25000000000':'42000000000'}}));
const txs=new Map();
const client={network:'mainnet',getChainIdentifier:async()=>({chainIdentifier:config.chainIdentifier}),
  getObjects:async()=>({objects:[market,...objects]}),getTransaction:async({digest})=>({Transaction:txs.get(digest)})};
const controllers=Array.from({length:4},key), controllerAdmin=key();
globalThis.fixture={config,client,db:{sql,pool},signers:{},
  proofWallets:controllers.map(k=>k.toSuiAddress()),admin:controllerAdmin.toSuiAddress()};
const {payoutMessage}=await import('./public/marketplace/payout-proof.js');
const {createOrderSigner,signerClients}=await import('./marketplace/order-service.mjs');
const {advanceCheckpoint}=await import('./marketplace/settlement.mjs');
const checkout=await import('./marketplace/checkout.mjs');
const {default:partners}=await import('./netlify/functions/nftree-partners.mjs');
const origin='https://nftree.net';
const api=async (body,status=200)=>{
  const response=await partners(new Request(origin+'/.netlify/functions/nftree-partners',{
    method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),{ip:body.wallet || 'fixture'});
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
const issue=(order,proof,x=pair?.clients.issuer??signer(a),y=pair?.clients.verifier??signer(b))=>
  checkout.issueReviewedOrder(pool,client,order.nonce,proof,x,y,order.buyer);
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
  // Only the checkout schema is copied into the disposable database.
  // The old order-guard fixture was replaced by the post-binding migration.
  assert.deepEqual(migrations,[
    '20261216220000_nftree_referrals.sql',
    '20261217010000_referral_networks.sql',
    '20261217020000_primary_reviews.sql',
    '20261217040000_permanent_referrals.sql',
    '20261217050000_order_guards.sql',
    '20261217060000_market_readiness.sql',
  ]);
  const legacy=key(),expired=key();
  for (const file of migrations) {
    if (file.endsWith('permanent_referrals.sql')) {
      const oldCode=createHash('sha256').update(suiLinkSeed(ref.toSuiAddress())).digest('hex');
      await pool.query('INSERT INTO nftree_affiliates(wallet,code) VALUES ($1,$2)',[ref.toSuiAddress(),oldCode]);
      await pool.query(`INSERT INTO nftree_attribution(buyer,code,expires_at)
        VALUES ($1,$3,now()+interval '1 day'),($2,$3,now()-interval '1 day')`,
        [legacy.toSuiAddress(),expired.toSuiAddress(),oldCode]);
    }
    await pool.query(await readFile(path+file,'utf8'));
  }
  assert.equal((await pool.query('SELECT inet_server_addr() AS ip')).rows[0].ip,null);
  pass('Disposable PostgreSQL migrations on private socket');
  {
    const service=(role,k)=>createOrderSigner({role,pool,client,sign:bytes=>k.sign(bytes)});
    const services=globalThis.fixture.signers;
    services.issuer=service('issuer',a);
    services.verifier=service('verifier',b);
    assert.throws(()=>service('unknown',a),/disabled/);
    await assert.rejects(services.issuer('a'.repeat(64)),/Missing payout proof/);
    pass('Unknown signer role and incomplete proof set blocked');
    const endpoint={url:'https://nftree.net/v1/authorize'};
    assert.throws(()=>signerClients(endpoint,endpoint),/Independent/);
    await assert.rejects(services.verifier('unsigned bytes'),/Invalid nonce/);
    pass('Shared endpoint and arbitrary signing payload rejected');
    const challenge=(k,purpose='payoutProof',status=200)=>
      api({action:'payoutChallenge',purpose,wallet:k.toSuiAddress()},status);
    await challenge(buyer,'payoutProof',403);
    await challenge(controllers[0],'payoutStatus',403);
    pass('Only the designated role can request its proof or admin status');
    for (const k of controllers) {
      const c=await challenge(k);
      const message=payoutMessage(c);
      const verify={action:'verify',wallet:c.wallet,nonce:c.nonce};
      await api({...verify,signature:await sign(buyer,message)},401);
      verify.signature=await sign(k,message);
      const result=await api(verify);
      assert.ok(result.verifiedAt && result.payments===false);
      await api(verify,409);
    }
    pass('Four one-time personal proofs reject wrong signatures and replay');
    const c=await challenge(controllerAdmin,'payoutStatus');
    const status=await api({action:'verify',wallet:c.wallet,nonce:c.nonce,
      signature:await sign(controllerAdmin,payoutMessage(c))});
    assert.equal(status.records.length,4);
    assert.ok(status.records.every(r=>r.verified_at && !r.signature && !r.message));
    pass('Admin sees verification dates without signatures');
    await pool.query("UPDATE nftree_payout_evidence SET message='changed' WHERE role_id=3");
    await assert.rejects(services.verifier('a'.repeat(64)),/Unverified payout destination/);
    const fresh=await challenge(controllers[3]);
    await api({action:'verify',wallet:fresh.wallet,nonce:fresh.nonce,
      signature:await sign(controllers[3],payoutMessage(fresh))});
    await assert.rejects(services.issuer('a'.repeat(64)),/Missing reservation/);
    pass('Independent signer checks stored proofs and requires a reservation');
    if(transport){
      const {startPair}=await import('./private-signers.mjs');
      pair=await startPair(pool,client,[a,b]);
      Object.assign(services,pair.clients);
    }
  }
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
  await api({action:'challenge',purpose:'bind',code,wallet:ref.toSuiAddress()},400);
  pass('Registration, replay and self-referral protection');
  const confirmed=await signed(buyer,'bind',{code});
  assert.equal(confirmed.data.binding.recipient,ref.toSuiAddress());
  const alternate=key(), other=(await signed(alternate,'register')).data.affiliate.code;
  const bindProof=async(k,c)=>{
    const wallet=k.toSuiAddress();
    const intent=await api({action:'challenge',wallet,purpose:'bind',code:c});
    return {action:'verify',nonce:intent.nonce,wallet,signature:await sign(k,proofText(intent))};
  };
  assert.equal(confirmed.data.binding.permanent,true);
  assert.equal(confirmed.data.binding.expires_at,null);
  await api(confirmed.verify,409);
  await api(await bindProof(buyer,other),409);
  await api({action:'challenge',wallet:buyer.toSuiAddress(),purpose:'confirm',code},400);
  await api({action:'challenge',wallet:buyer.toSuiAddress(),purpose:'bind',network:'sui:testnet',code},400);
  pass('No replay, replacement, obsolete proof purpose or wrong network');
  const temp=(await signed(legacy,'dashboard')).data.binding;
  assert.equal(temp.permanent,false);
  assert.ok(Date.parse(temp.expires_at)>Date.now());
  await api(await bindProof(legacy,other),409);
  assert.equal((await signed(legacy,'bind',{code})).data.binding.permanent,true);
  assert.equal((await signed(expired,'dashboard')).data.binding,null);
  pass('Preserve temporary terms and require fresh consent for permanent enrollment');
  const racer=key();
  const pending=await Promise.all([bindProof(racer,code),bindProof(racer,other)]);
  const outcomes=await Promise.all(pending.map(async body=>{
    const res=await partners(new Request(origin+'/.netlify/functions/nftree-partners',{
      method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}),{ip:'race'});
    return res.status;
  }));
  assert.deepEqual(outcomes.sort(),[200,409]);
  pass('Competing confirmations have exactly one winner');
  const secondary=key(),wallet=secondary.toSuiAddress(),root=buyer.toSuiAddress();
  const requestLink=()=>api({action:'challenge',purpose:'link',wallet,root,code});
  const orphan=await requestLink();
  await api({action:'verify',nonce:orphan.nonce,wallet,signature:await sign(secondary,proofText(orphan))},401);
  const intent=await requestLink(),nonce=intent.nonce;
  const authorize={action:'authorizeLink',wallet:root,nonce,signature:await sign(buyer,proofText(intent))};
  await api({...authorize,signature:await sign(buyer,proofText(orphan))},401);
  await api(authorize);
  await api(authorize,409);
  await api({action:'pendingLink',wallet:root,nonce},409);
  const second=await api({action:'pendingLink',wallet,nonce});
  assert.equal(proofText(second),proofText(intent));
  pass('Both wallets must sign the same one-time link');
  const finish={action:'verify',wallet,nonce,signature:await sign(secondary,proofText(second))};
  await api({...finish,signature:authorize.signature},401);
  const linked=await api(finish);
  assert.equal(linked.binding.root_wallet,root);
  assert.equal(linked.binding.code,code);
  await api(finish,409);
  await api(await bindProof(secondary,other),409);
  assert.equal((await signed(buyer,'dashboard')).data.members.length,2);
  pass('Linked buyer shares one permanent referrer and cannot rebind');
  {
    const {planMembers}=await import('./marketplace/dual-binding.mjs');
    const readEmpty=async()=>null;
    const plan=await planMembers(pool,client,wallet,readEmpty);
    assert.deepEqual(plan,[{buyer:root,root,recipient:ref.toSuiAddress()},{buyer:wallet,root,recipient:ref.toSuiAddress()}]);
    assert.deepEqual(await planMembers(pool,client,wallet,async w=>plan.find(x=>x.buyer===w)),[]);
    await assert.rejects(planMembers(pool,client,wallet,async w=>({buyer:w,root,recipient:id()})),/Hold referral/);
    await assert.rejects(planMembers(pool,client,key().toSuiAddress(),readEmpty),/Hold referral/);
    console.log('DUAL PASS permanent root and linked imports, replay, conflict and unknown buyer');
  }
  const linkedReview=await review(secondary,0);
  assert.equal(linkedReview.permanent,true);
  assert.equal(linkedReview.until,null);
  assert.equal(linkedReview.recipient,ref.toSuiAddress());
  assert.equal(linkedReview.legs.find(x=>x.leg===2).amount,'1000000000');
  pass('Automatic 4% from a second verified Sui wallet');
  await assert.rejects(pool.query('DELETE FROM nftree_buyer_bindings WHERE buyer=$1',[wallet]));
  await assert.rejects(pool.query('UPDATE nftree_buyer_bindings SET code=$1 WHERE buyer=$2',[other,wallet]));
  await assert.rejects(pool.query('UPDATE nftree_referral_wallets SET address=$1 WHERE code=$2',[id(),code]));
  pass('Database rejects removal and payout redirection');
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
  await signed(changed,'bind',{code});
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
  if(pair){
    for(const [i,role] of ['issuer','verifier'].entries()){
      const k=key(),draft=await review(k,6+i),proof=await sign(k,orderConsent(draft));
      // Wait for the surviving response even on failure so no request outlives its test.
      const calls=[];
      const invoke=name=>nonce=>{
        const result=(name===role?pair.offline[name]:pair.clients[name])(nonce);
        calls.push(result);
        return result;
      };
      await assert.rejects(issue(draft,proof,invoke('issuer'),invoke('verifier')),{code:'ENOENT'});
      const states=await Promise.allSettled(calls);
      assert.equal(states.length,2);
      assert.equal(states[1-i].status,'fulfilled');
      assert.equal(states[i].status,'rejected');
      assert.deepEqual((await pool.query('SELECT signature,counter_signature FROM nftree_primary_orders WHERE nonce=$1',
        [draft.nonce])).rows,[{signature:null,counter_signature:null}]);
      await assert.rejects(issue(draft,proof),/Duplicate or overlapping/);
      assert.equal(await count(),0);
    }
    assert.deepEqual(pair.counts,[1,1]);
    console.log('AUTH PASS either outage leaves an unsigned reservation and no credit');
  }
  const concurrent=await Promise.allSettled([issue(order,consent),issue(order,consent)]);
  assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
  assert.match(concurrent.find(x=>x.status==='rejected').reason.message,/Duplicate or overlapping/);
  const {transaction:txDraft,envelope}=concurrent.find(x=>x.status==='fulfilled').value;
  assert.equal(txDraft.sender,order.buyer);
  assert.equal(txDraft.commands[1].MoveCall.function,'buy');
  pass('Concurrent issuance creates a single unsigned draft');
  const {checkedDraft,preparePrimaryOrder,canReviewOrder}=await import('./src/primary-order.js');
  assert.equal(canReviewOrder(),false);
  await assert.rejects(preparePrimaryOrder(order.buyer,order,envelope),/Authorization unavailable/);
  pass('Wallet authorization disabled without independent pins');
  const reconstructed=await checkedDraft(config,order.buyer,order,envelope);
  assert.deepEqual(reconstructed,txDraft);
  assert.equal(reconstructed.commands.length,2);
  assert.equal(reconstructed.commands[0].$kind,'SplitCoins');
  assert.equal(reconstructed.commands[1].MoveCall.module,'primary');
  assert.deepEqual(reconstructed.commands[1].MoveCall.typeArguments,[NFTREE_TYPE]);
  pass('Wallet reproduces exactly the two intended commands');
  await assert.rejects(checkedDraft(config,direct.toSuiAddress(),order,envelope));
  await assert.rejects(checkedDraft(config,order.buyer,{...order,expires:Date.now()-1},envelope));
  await assert.rejects(checkedDraft(config,order.buyer,order,{...envelope,nonce:id().slice(2)}));
  await assert.rejects(checkedDraft(config,order.buyer,order,{...envelope,counterSignature:envelope.signature}));
  await assert.rejects(checkedDraft(config,order.buyer,{...order,revision:'99'},envelope));
  pass('Wallet rejects substitution, duplicate signatures and expiry');
  const fresh=key(),q=await review(fresh,5);
  const request={action:'authorizeOrder',network:'sui:mainnet',wallet:q.buyer,nonce:q.nonce,
    signature:await sign(fresh,orderConsent(q))};
  await api({...request,price:q.price},400);
  await api({...request,wallet:order.buyer},409);
  await api({...request,signature:consent},409);
  pass('Authorization API rejects extra terms, wrong buyer and unrelated consent');
  const result=await api(request);
  assert.equal(result.payments,false);
  assert.deepEqual(Object.keys(result.envelope).sort(),['counterSignature','issued','nonce','signature']);
  assert.equal((await checkedDraft(config,q.buyer,q,result.envelope)).sender,q.buyer);
  await api(request,409);
  pass('Signed request returns authorizations once and never supplies executable commands');
  const ordinary=await review(direct,1);
  assert.equal(ordinary.recipient,null);
  assert.equal(ordinary.legs.length,4);
  await issue(ordinary,await sign(direct,orderConsent(ordinary)));
  await api(await bindProof(direct,code),409);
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
  const secondOrder=await review(secondary,2);
  const linkedAuthorization=await issue(secondOrder,await sign(secondary,orderConsent(secondOrder)));
  assert.equal(linkedAuthorization.transaction.sender,secondary.toSuiAddress());
  pass('Both enrollment signatures reverified before authorizing a linked buyer');
  if(pair){
    // One surviving call per outage, then four successful orders per role.
    assert.deepEqual(pair.counts,[5,5]);
    for(const draft of [order,q,ordinary,secondOrder]){
      const saved=await pool.query('SELECT signature,counter_signature FROM nftree_primary_orders WHERE nonce=$1',[draft.nonce]);
      assert.equal(saved.rows.length,1);
      const {signature,counter_signature}=saved.rows[0];
      assert.ok(/^[a-f0-9]{128}$/.test(signature));
      assert.ok(/^[a-f0-9]{128}$/.test(counter_signature));
      assert.ok(signature!==counter_signature);
      for(const role of ['issuer','verifier'])
        await assert.rejects(pair.clients[role](draft.nonce),/Order unavailable/);
    }
    assert.deepEqual(pair.counts,[5,5]);
    console.log('AUTH PASS four paired authorizations and signed-order replay blocked');
  }
  const forged=key(), forgedBuyer=forged.toSuiAddress(), fakeNonce=id().slice(2);
  const fakeMessage=proofText({wallet:forgedBuyer,code,purpose:'bind',nonce:fakeNonce,
    recipient:ref.toSuiAddress(),expires:new Date(Date.now()+300000).toISOString()});
  await pool.query(`INSERT INTO nftree_buyer_bindings
    (network,buyer,root_network,root_wallet,code,recipient,nonce,message,buyer_signature)
    VALUES ('sui:mainnet',$1,'sui:mainnet',$1,$2,$3,$4,$5,$6)`,
    [forgedBuyer,code,ref.toSuiAddress(),fakeNonce,fakeMessage,await sign(alternate,fakeMessage)]);
  const forgedReview=await review(forged,3);
  await assert.rejects(issue(forgedReview,await sign(forged,orderConsent(forgedReview))),/Unverified enrollment/);
  pass('Stored referral with an invalid enrollment signature cannot authorize a draft');
  const dashboard=(await signed(ref,'dashboard')).data;
  assert.deepEqual(dashboard.earnings,[{network:'sui:mainnet',asset:'0x2::sui::SUI',decimals:9,amount_atomic:'1000000000'}]);
  pass('Signed dashboard reports exactly one simulated SUI');
  {
    const checkpoint={sequenceNumber:11n,digest:'tip',summary:{previousDigest:'anchor',contentDigest:'content'},
      contents:{digest:'content',transactions:[{transaction:tx.digest,effects:'fx'}]},
      transactions:[{digest:tx.digest,effects:{digest:'fx',eventsDigest:'ev'},events:{digest:'ev',events:tx.events}}]};
    const feed=c=>({...client,ledgerService:{
      getServiceInfo:()=>({response:Promise.resolve({checkpointHeight:11n})}),
      getCheckpoint:()=>({response:Promise.resolve({checkpoint:c})})}});
    const step=(c=checkpoint)=>advanceCheckpoint({pool,sql,client:feed(checkpoint),witness:feed(c)});
    await assert.rejects(step(),/anchor/);
    pass('Monitoring refuses an unseeded cursor');
    await pool.query(`INSERT INTO nftree_settlement_cursor(chain_id,package_id,market_id,sequence,digest)
      VALUES ($1,$2,$3,10,$4)`,[config.chainIdentifier,config.packageId,config.marketId,'anchor']);
    await assert.rejects(step({...checkpoint,transactions:[]}),/coverage/);
    await assert.rejects(step({...checkpoint,summary:{...checkpoint.summary,previousDigest:'fork'}}),/continuity/);
    pass('Incomplete or disconnected checkpoints rejected');
    await assert.rejects(step({...checkpoint,digest:'other'}),/disagree/);
    const divergent={...feed(checkpoint),getTransaction:async()=>({Transaction:{...tx,events:[]}})};
    await assert.rejects(advanceCheckpoint({pool,sql,client:feed(checkpoint),witness:divergent}),/evidence differs/);
    const state=(await pool.query('SELECT * FROM nftree_settlement_cursor')).rows[0];
    assert.equal(state.failures,4);
    assert.equal(String(state.sequence),'10');
    pass('Witness disagreement leaves cursor unchanged and records failures');
    assert.deepEqual(await step(),{state:'advanced',sequence:'11',sales:1});
    assert.equal(await count(),1);
    assert.deepEqual(await step(),{state:'waiting',next:'12'});
    pass('Checkpoint replay advances once without duplicate commission and waits at tip');
  }
  assert.equal(checks.length,44);
  const {poolChecks}=await import('./pool-fixtures.mjs');
  await api({action:'challenge',wallet:key().toSuiAddress(),purpose:'poolLedger'},403);
  const preview=await signed(secondary,'poolPreview');
  assert.equal(preview.data.binding.recipient,ref.toSuiAddress());
  assert.equal(preview.data.payments,false);
  await api(preview.verify,409);
  assert.deepEqual((await signed(key(),'poolPreview')).data.binding,{code:null,recipient:null});
  assert.equal((await signed(controllerAdmin,'poolLedger')).data.available,false);
  console.log('POOL PASS restricted dashboard, unavailable ledger, linked and direct previews, replay rejection');
  const checkPending=async digest=>{
    const ledger=(await signed(controllerAdmin,'poolLedger')).data;
    assert.equal(ledger.records.find(r=>r.digest===digest).status,'pending');
    assert.equal(ledger.payments,false);
  };
  const previous=await poolChecks({db:pool,client,buyer,secondary,ref,sign,key,id,count,pending:checkPending});
  const view=await signed(controllers[1],'poolLedger');
  assert.equal(view.data.available,true);
  assert.equal(view.data.records.length,3);
  assert.ok(view.data.records.every(r=>r.status==='paid'&&r.payment&&r.settled));
  assert.equal(view.data.records.filter(r=>r.recipient).length,2);
  await api(view.verify,409);
  const {ledgerSnapshot}=await import('./marketplace/pool-dashboard.mjs');
  const mismatch={query:async q=>{
    const result=await pool.query(q);
    for(const row of result.rows)if(row.credited)row.amount='1';
    return result;
  }};
  const held=await ledgerSnapshot(mismatch,controllerAdmin.toSuiAddress());
  assert.equal(held.records.filter(r=>r.status==='hold').length,2);
  console.log('POOL PASS admin pending, fund paid, mismatched credit held, ledger replay rejection');
  // Test on the isolated PostgreSQL socket only, after the direct sale has settled.
  const creatorSql=await readFile('referral-names.sql','utf8');
  const rehearsal=await pool.connect();
  try {
    await rehearsal.query('BEGIN');
    await rehearsal.query(creatorSql);
    assert.equal((await rehearsal.query('SELECT * FROM public.nftree_referral_names')).rowCount,0);
    await rehearsal.query('ROLLBACK');
    const objects=await rehearsal.query(`SELECT
      to_regclass('public.nftree_referral_names') AS names,
      to_regprocedure('public.nftree_keep_referral_names()') AS guard`);
    assert.deepEqual(objects.rows,[{names:null,guard:null}]);
    await rehearsal.query(creatorSql);
    await assert.rejects(rehearsal.query(creatorSql),{code:'42P07'});
  } finally {rehearsal.release(true)}
  console.log('NAMES PASS transactional install, rollback and reinstall');
  const {nameMessage}=await import('./public/marketplace/referral-name.js');
  const beforeNames=await count();
  for(const name of ['admin','NFTreeSupport','mischief-finance','MischiefFinance','a/b','ab','écho'])
    await api({action:'checkName',name},400);
  const proofFor=async(k,name,c)=>{
    const wallet=k.toSuiAddress();
    const t=await api({action:'claimName',name,wallet,code:c});
    return {action:'verify',wallet,nonce:t.nonce,signature:await sign(k,nameMessage(t))};
  };
  await api({action:'claimName',wallet:buyer.toSuiAddress(),name:'MyChannel',code},403);
  const valid=await proofFor(ref,'MyChannel',code);
  const collision=await proofFor(alternate,'MYCHANNEL',other);
  const extra=await proofFor(ref,'AnotherName',code);
  await api({...valid,signature:collision.signature},401);
  assert.equal((await api(valid)).code,code);
  await api(valid,409);
  await api(collision,409);
  await api(extra,409);
  assert.equal((await api({action:'checkName',name:'mychannel'})).available,false);
  const resolved=await api({action:'resolveName',name:'myCHANNel'});
  assert.equal(resolved.code,code);
  assert.equal((await api({action:'resolve',code})).recipient,ref.toSuiAddress());
  await assert.rejects(pool.query("UPDATE nftree_referral_names SET name='SwitchName'"));
  await assert.rejects(pool.query('DELETE FROM nftree_referral_names'));
  await assert.rejects(pool.query('TRUNCATE nftree_referral_names'));
  assert.equal((await api({action:'nameInfo',code})).name,'MyChannel');
  const returningAddress=previous.key.toSuiAddress();
  const priorReceipt=async()=> (await pool.query(
    'SELECT r.code,r.recipient,t.payment_digest FROM nftree_pool_reviews r JOIN nftree_pool_receipts t USING(digest) WHERE r.buyer=$1 AND t.digest=$2',
    [returningAddress,previous.digest])).rows;
  const history=await priorReceipt();
  assert.equal(history.length,1);
  assert.ok(history[0].payment_digest && history[0].recipient===null && history[0].code===null);
  await signed(previous.key,'bind',{code:resolved.code});
  await api(await bindProof(previous.key,other),409);
  const future=await previous.next();
  assert.equal(future.recipient,ref.toSuiAddress());
  assert.equal(future.plan.payments.find(p=>p.leg===2).amount,'1000000000');
  assert.deepEqual(await priorReceipt(),history);
  assert.equal(await count(),beforeNames);
  console.log('NAMES PASS unique claims, signed ownership, past sale unchanged and future 4 percent');
  console.log('NFTree.net checkout suite complete',checks.length);
} finally {try {await pair?.close()} finally {await pool.end()}}
