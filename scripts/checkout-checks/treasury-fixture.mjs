import './boundary.mjs';
import {verifyAccess} from '../../marketplace/r2a-connections.mjs';
import {officialTrial} from './official-fixture.mjs';
import pg from 'pg';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {Ed25519Keypair} from '@mysten/sui/keypairs/ed25519';
import {purchase,encode,output,coinType,page,fund} from './auto-pool-fixture.mjs';
import {chain,unsignedDistribution,inspectSale,distribution} from '../../marketplace/pool-sale.mjs';
import {createHash} from 'node:crypto';
import {createTreasuryReview} from '../../marketplace/treasury-authorization.mjs';
import {referralGateway} from '../../marketplace/referral-service.mjs';
import {advance,sweep,paymentReservation,rememberPayment} from '../../marketplace/treasury-worker.mjs';
const host=process.env.NFTREE_TEST_SOCKET;
assert(/^\/tmp\/treasury-test\.[a-zA-Z0-9]{8}$/.test(host));
const db=new pg.Pool({host,user:'fixture',database:'postgres',port:Number(process.env.PGPORT),allowExitOnIdle:true});
await db.query('CREATE ROLE netlifydb_owner LOGIN CREATEROLE NOSUPERUSER NOCREATEDB');
await db.query('ALTER DATABASE postgres OWNER TO netlifydb_owner');
await db.query('ALTER SCHEMA public OWNER TO netlifydb_owner');
const owner=new pg.Pool({host,user:'netlifydb_owner',database:'postgres',port:Number(process.env.PGPORT),allowExitOnIdle:true});
const path='netlify/database/migrations';
for(const migration of (await readdir(path)).sort().filter(f=>f>='20261216220000'&&f.endsWith('.sql'))){
 const sql=await readFile(path+'/'+migration,'utf8');
 if(migration==='20261223010000_release2_disabled_accounts.sql'){
  // Deliberately fail on the last group in this disposable database.
  await db.query('GRANT SELECT ON nftree_login_challenges TO nftree_r2_worker');
  await assert.rejects(owner.query(sql),/Grant check failed: nftree_r2_worker/);
  const afterFailure=await owner.query(await readFile('scripts/checkout-checks/verify-disabled-accounts.sql','utf8'));
  assert.deepEqual(afterFailure.rows.map(r=>r.login_status),['ABSENT','ABSENT','ABSENT']);
  await db.query('REVOKE SELECT ON nftree_login_challenges FROM nftree_r2_worker');
  console.error('Verified rollback on unexpected worker privilege');
  await owner.query(sql);
  await assert.rejects(owner.query(sql),/Account already exists/);
 }else await owner.query(sql);
}
// Disposable fixture only. Check the actual staged state before simulating later login.
const verify = await readFile('scripts/checkout-checks/verify-disabled-accounts.sql','utf8');
assert.deepEqual((await owner.query(verify)).rows,['gateway','report','worker'].map(service=>({
 service,login_status:'DISABLED',restricted:true,membership_ok:true
})));
assert.equal((await db.query("SELECT count(*)::int n FROM pg_authid WHERE rolname IN ('nftree_r2_report_login','nftree_r2_gateway_login','nftree_r2_worker_login') AND rolpassword IS NULL")).rows[0].n,3);
console.error('Verified three disabled fixture accounts without passwords');
if (process.argv.includes('--staging-only')) {
 await owner.end();
 await db.end();
 process.exit(0);
}
import {checkedPool,productionPool} from '../../marketplace/r2a-connections.mjs';
import disabled,{officialGateway,stagedGateway,privateWorker,summary,cleanup} from '../../marketplace/r2a-runtime.mjs';
import {resolveBuyer} from '../../marketplace/shop-policy.mjs';
const origin='https://nftree.net',network='sui:mainnet';
assert.throws(()=>productionPool('gateway',{}));
assert.equal((await disabled()).status,403);
await assert.rejects(()=>checkedPool(owner,'gateway','netlifydb_owner','postgres').connect(),/held/);
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
const ca=await readFile(host+'/server.crt','utf8');
const secret=()=>randomBytes(32).toString('hex');
let recovery;
async function probe(config,expected){
 const c=new pg.Client(config);
 try{await assert.rejects(()=>c.connect(),e=>e.code===expected)}finally{await c.end()}
}
async function runtime(role){
 const user='nftree_r2_'+role+'_login';
 const password=secret();
 assert(['report','gateway','worker'].includes(role));
 await owner.query('ALTER ROLE '+user+" LOGIN PASSWORD '"+password+"'");
 const config={host:'127.0.0.1',port:Number(process.env.PGPORT),database:'postgres',user,password,
  ssl:{ca,rejectUnauthorized:true},connectionTimeoutMillis:5000,allowExitOnIdle:true,
  statement_timeout:8000,idle_in_transaction_session_timeout:15000,options:'-c search_path=pg_catalog,public,pg_temp'};
 await probe({...config,password:secret()},'28P01');
 await probe({...config,ssl:false},'28000');
 await probe({...config,ssl:{rejectUnauthorized:true}},'DEPTH_ZERO_SELF_SIGNED_CERT');
 const live=new pg.Client(config);
 await live.connect();
 try{
  const result=await live.query('SELECT ssl,current_user AS u FROM pg_stat_ssl WHERE pid=pg_backend_pid()');
  assert.deepEqual(result.rows,[{ssl:true,u:user}]);
  const replacement=secret();
  await owner.query('ALTER ROLE '+user+" PASSWORD '"+replacement+"'");
  await probe(config,'28P01');
  assert.equal((await live.query('SELECT 1')).rowCount,1);
  config.password=replacement;
 }finally{await live.end()}
 for(const valid of [true,false]){
  const probeResult=spawnSync(process.execPath,['scripts/checkout-checks/identity-readonly.mjs',
    role,config.host,config.database,String(config.port)],{input:valid?config.password:password,
    encoding:'utf8',timeout:12000,env:{NODE_EXTRA_CA_CERTS:host+'/server.crt'}});
  assert.equal(probeResult.status,valid?0:1);
  assert.equal(probeResult.stdout.trim(),valid?role+' read-only check passed':'');
  assert.equal(probeResult.stderr.trim(),valid?'':'Database check held');
 }
 console.error(role+': separate read-only process accepted new password and refused retired password');
 if(role==='report')recovery={...config,database:'recovered'};
 console.error(role+': verified TLS, SCRAM, wrong password, plaintext and untrusted certificate rejection, rotation and old session persistence');
 return checkedPool(new pg.Pool(config),role,user,'postgres');
}
const gateway=await runtime('gateway'),worker=await runtime('worker'),reader=await runtime('report');
import {summarySQL} from './access-summary.mjs';
const accessRows=(await owner.query(summarySQL)).rows;
assert.equal(accessRows.length,3);
for(const {service,...flags} of accessRows)assert(Object.values(flags).every(v=>v===true),service);
console.error('PASS catalog-only SQL summary for three fixture identities');
await owner.end();
for(const pool of [gateway,worker,reader])assert(await verifyAccess(pool));
for(const [pool,change,undo] of [
 [gateway,'GRANT UPDATE(payment_digest) ON nftree_pool_receipts TO nftree_r2_gateway','REVOKE UPDATE(payment_digest) ON nftree_pool_receipts FROM nftree_r2_gateway'],
 [worker,'GRANT SELECT ON nftree_login_challenges TO nftree_r2_worker','REVOKE SELECT ON nftree_login_challenges FROM nftree_r2_worker'],
 [gateway,'REVOKE SELECT ON nftree_affiliates FROM nftree_r2_gateway','GRANT SELECT ON nftree_affiliates TO nftree_r2_gateway'],
 [gateway,'ALTER TABLE nftree_service_limits DISABLE ROW LEVEL SECURITY','ALTER TABLE nftree_service_limits ENABLE ROW LEVEL SECURITY']
]){
 await db.query(change);
 try{await assert.rejects(()=>verifyAccess(pool),/held/)}finally{await db.query(undo)}
 assert(await verifyAccess(pool));
}
console.error('PASS exact grants, excess column and relation grants, missing affiliate read, and disabled rate-limit RLS');
await db.query('GRANT SELECT ON nftree_login_challenges TO nftree_r2_report');
await assert.rejects(()=>verifyAccess(reader),/held/);
await db.query('REVOKE SELECT ON nftree_login_challenges FROM nftree_r2_report');
console.error('Three direct read-only identity checks passed. Reporting group access to login challenges refused.');
await db.query('GRANT nftree_r2_worker TO nftree_r2_gateway_login');
await assert.rejects(()=>gateway.connect(),/held/);
await db.query('REVOKE nftree_r2_worker FROM nftree_r2_gateway_login');
await db.query('GRANT SELECT ON nftree_login_challenges TO nftree_r2_report_login');
await assert.rejects(()=>reader.connect(),/held/);
await db.query('REVOKE SELECT ON nftree_login_challenges FROM nftree_r2_report_login');
console.error('Owner, mixed membership, direct excess grants, missing config and disabled endpoint checks passed');
const checkRequest=path=>new Request(origin+'/.netlify/functions/nftree-'+path,{method:'POST',headers:{origin,'content-type':'application/json'},body:'{}'});
const authOnly=officialGateway({pool:gateway});
const officialOnly=officialGateway({pool:gateway,pins:{}});
for(const path of ['pool-review','treasury-review','tradeport','submit'])assert.equal(
 (await officialOnly(checkRequest(path),{ip:'192.0.2.1'})).status,403);
console.error('PASS official-only handler excluded treasury, pool, TradePort and submission routes');
for(const path of ['pool-review','quote','treasury-review','submit','tradeport']){
 assert.equal((await authOnly(checkRequest(path),{ip:'192.0.2.1'})).status,403);
}
assert.equal((await authOnly(checkRequest('wallet-session'),{})).status,403);
assert.equal((await db.query('SELECT count(*) FROM nftree_service_limits')).rows[0].count,'0');
console.error('Sign-in-only gate refused purchase, quote, treasury, TradePort and untrusted context before DB use');
const report='SELECT * FROM public.nftree_r2_status';
for(const [pool,sql] of [
 [reader,'SELECT * FROM nftree_distribution_queue LIMIT 0'],
 [reader,'DELETE FROM nftree_verified_sales WHERE false'],
 [worker,'SELECT * FROM nftree_referral_sessions LIMIT 0'],
 [worker,'INSERT INTO nftree_official_quotes DEFAULT VALUES'],
 [gateway,'INSERT INTO nftree_pool_reviews(proof) VALUES(NULL)'],
 [gateway,'INSERT INTO nftree_referral_sessions(requests) VALUES(0)'],
 [gateway,'UPDATE nftree_service_limits SET expires=now() WHERE false'],
 [gateway,'INSERT INTO nftree_service_limits VALUES(\'bad\',0,now())'],
 [gateway,'INSERT INTO nftree_verified_sales DEFAULT VALUES'],
 [reader,'SELECT proof FROM nftree_pool_reviews LIMIT 0'],
 [reader,'SELECT * FROM nftree_referral_sessions LIMIT 0'],
 [worker,'SELECT * FROM nftree_login_challenges LIMIT 0'],
 [worker,'UPDATE nftree_treasury_approvals SET proof=NULL WHERE false'],
 [gateway,'UPDATE nftree_distribution_queue SET proposed_payment=NULL WHERE false'],
 [gateway,'INSERT INTO nftree_referral_commissions DEFAULT VALUES'],
 [gateway,'UPDATE nftree_referral_sessions SET expires=now() WHERE false']
]) await assert.rejects(()=>pool.query(sql),e=>e.code==='42501');
const {expireSessions}=await import('../../marketplace/referral-service.mjs');
await gateway.query("INSERT INTO nftree_service_limits VALUES ('active',1,now()+interval '1 hour'),('old',1,now()-interval '1 hour')");
assert.deepEqual((await gateway.query('DELETE FROM nftree_service_limits RETURNING bucket')).rows,[{bucket:'old'}]);
await gateway.query("INSERT INTO nftree_service_limits VALUES ('expired',1,now()-interval '1 hour')");
await cleanup(gateway);
assert.deepEqual((await gateway.query('SELECT bucket FROM nftree_service_limits')).rows,[{bucket:'active'}]);
console.error('Three restricted logins, 16 access denials and expiration-only cleanup passed');
let n=300,previewDigest;
const id=()=>'0x'+(++n).toString(16).padStart(64,'0');
export async function trial({pins,key,first,second,code,mode,snapshot,invite}){
 const account=new Ed25519Keypair(),buyer=account.toSuiAddress();
 for(const recipient of [first,second]){
  await db.query('INSERT INTO nftree_affiliates(code,wallet) VALUES($1,$2) ON CONFLICT DO NOTHING',[code(recipient),recipient]);
 }
 const raw=await purchase(buyer,id);
 const {transactionBcs:bytes,digest}=raw.transaction;
 const reported=async()=> (await reader.query(report)).rows.find(row=>row.digest===digest)?.state;
 let cookie='';
 const reviewer=new Ed25519Keypair();
 let fixtureClient=buyer.slice(2);
 const service=referralGateway({pool:gateway,pins,sign:data=>key.sign(data),clientAddress:()=>fixtureClient,
  buildPoolDraft:async()=>bytes,snapshot:async w=>({...await snapshot(w),time:Date.now(),
  member:mode==='permanent'?{buyer,root:buyer,recipient:second}:null})},createTreasuryReview(reviewer.toSuiAddress()));
 const identities=new Map();
 const call=(body,token=cookie,path='nftree-pool-review',wallet=identities.get(token)||buyer)=>service(new Request(origin+'/.netlify/functions/'+path,
  {method:'POST',headers:{origin,cookie:token,'x-nftree-wallet':wallet,'content-type':'application/json'},body:JSON.stringify(body)}));
 const denied=async promise=>assert.equal((await promise).status,409);
 const sign=async(k,msg)=>(await k.signPersonalMessage(new TextEncoder().encode(msg))).signature;
 const tokenOf=res=>res.headers.get('set-cookie').split(';')[0];
 const auth='nftree-wallet-session';
 async function login(k){
  const start=await call({action:'challenge',buyer:k.toSuiAddress()},'',auth);
  const ticket=tokenOf(start);
  const {message,nonce}=await start.json();
  const verify={action:'verify',nonce,proof:await sign(k,message)};
  await denied(call(verify,'',auth));
  await denied(call({...verify,proof:await sign(new Ed25519Keypair(),message)},ticket,auth));
  const session=tokenOf(await call(verify,ticket,auth));
  assert.notEqual(ticket,session);
  await denied(call(verify,ticket,auth));
  identities.set(session,k.toSuiAddress());
  return session;
 }
 if(mode==='referred'){
  for(const reason of ['logout','timeout']){
   const start=await call({action:'challenge',buyer},'',auth);
   const ticket=tokenOf(start);
   const {message,nonce}=await start.json();
   if(reason==='logout')assert.equal((await call({action:'logout'},ticket,auth)).status,200);
   else await db.query("UPDATE nftree_login_challenges SET expires=now()-interval '1 second' WHERE nonce=$1",[nonce]);
   await denied(call({action:'verify',nonce,proof:await sign(account,message)},ticket,auth));
  }
  console.error('Pending challenge logout and timeout passed');
 }
 if(mode==='referred'){
  for(const stage of ['snapshot','sign']){
   fixtureClient='session-revocation-'+stage;
   const ticket=await login(account);
   let calls=0;
   const revoke=async()=>assert.equal((await call({action:'logout'},ticket,auth)).status,200);
   const check=referralGateway({pool:gateway,pins,clientAddress:()=>stage,
    snapshot:async w=>{
     if(stage==='snapshot')await revoke();
     return snapshot(w);
    },sign:async data=>{
     calls++;
     if(stage==='sign')await revoke();
     return key.sign(data);
    }});
   const res=await check(new Request(origin+'/.netlify/functions/nftree-quote',{
    method:'POST',headers:{origin,cookie:ticket,'x-nftree-wallet':buyer,'content-type':'application/json'},
    body:JSON.stringify({invite})}));
   assert.equal(res.status,409);
   assert.deepEqual(await res.json(),{error:'Refresh checkout'});
   assert.equal(calls,stage==='snapshot'?0:1);
  }
  fixtureClient=buyer.slice(2);
  console.error('Revocation during lookup prevented signing. Revocation during test signing withheld quote.');
 }
 cookie=await login(account);
 await denied(call({invite},cookie,'nftree-pool-review',reviewer.toSuiAddress()));
 await denied(call({invite},''));
 await denied(call({invite},cookie+'; '+cookie));
 await denied(call({invite},cookie,'unapproved'));
 await denied(call({invite},cookie.replace(/.$/, 'Z')));
 await denied(call({invite,amount:1}));
 await denied(call({invite,source:'tradeport'},cookie,'nftree-quote'));
 await denied(call({invite,recipient:second}));
 await denied(call({invite,source:'tradeport'}));
 const market=await (await call({invite},cookie,'nftree-quote')).json();
 const order=await (await call({invite})).json();
 const expected=mode==='permanent'?second:mode==='referred'?first:null;
 assert.equal(order.terms.recipient,expected);
 assert.equal(market.terms.recipient,expected);
 const official=await officialTrial(worker,pins,market,mode);
 await denied(call({invite}));
 const proof=(await account.signPersonalMessage(new TextEncoder().encode(order.review))).signature;
 assert.equal(await reported(),'awaiting-consent');
 const accept={action:'accept',digest,proof};
 await denied(call({...accept,proof:'bad'}));
 assert.equal((await call(accept)).status,200);
 await denied(call(accept));
 assert.equal(await reported(),'awaiting-delivery-check');
 const sale=inspectSale(raw,digest);
 let paid=null;
 const receive=async(_,v)=>({data:v.digest===digest?raw:paid});
 const ctx={pool:worker,firstCheckpoint:100,read:receive,witness:async(...a)=>receive(...a)};
 assert.throws(()=>privateWorker({...ctx,witness:ctx.read}));
 const batch=await privateWorker(ctx).reconcilePool();
 assert.equal(batch.results.length,1);
 assert.equal(batch.results[0].state,'review-required');
 assert.equal((await advance(ctx,digest)).state,'awaiting-treasury-review');
 assert.equal(await reported(),'awaiting-treasury-review');
 const {reserve,payments}=distribution(sale,expected);
 const rows=[output(sale.coin.objectId,fund,coinType,{balance:reserve.amount},{version:22}),
  ...payments.map(l=>output(id(),l.address,coinType,{balance:l.amount}))];
 rows[0].outputState.version=23;
 const tx=unsignedDistribution(sale,expected);
 assert.equal(batch.results[0].kind,undefined);
 const payment=await encode(tx);
 const rawPayment=Uint8Array.from(Buffer.from(payment.transactionBcs,'base64'));
 const policy={maxGasMist:4000000n,epoch:1n}; // synthetic fixture only
 const reserveExact=paymentReservation(reviewer.toSuiAddress());
 await assert.rejects(()=>reserveExact(worker,digest,rawPayment,policy));
 await assert.rejects(()=>rememberPayment(worker,digest,payment.digest));
 const path='nftree-treasury-review';
 const request={action:'review',digest};
 await denied(call(request,cookie,path));
 const token=await login(reviewer);
 const {message}=await (await call(request,token,path)).json();
 assert(message.includes(fund));
 const approve={action:'approve',digest,proof:await sign(reviewer,message)};
 await denied(call({...approve,proof:await sign(account,message)},token,path));
 await denied(call({...approve,proof:await sign(reviewer,message.replace('20.000000000','21.000000000'))},token,path));
 await denied(call({...approve,digest:payment.digest},token,path));
 const receipt=await (await call(approve,token,path)).json();
 assert.equal(receipt.kindHash,createHash('sha256').update(await tx.build({onlyTransactionKind:true})).digest('hex'));
 await denied(call(approve,token,path));
 assert.equal((await call({action:'logout'},token,auth)).status,200);
 await denied(call(request,token,path));
 assert.equal(await reported(),'reviewed-no-payment');
 await assert.rejects(()=>rememberPayment(worker,digest,rawPayment,policy));
 await assert.rejects(()=>reserveExact(worker,digest,rawPayment,{...policy,maxGasMist:3999999n}));
 await assert.rejects(()=>reserveExact(worker,digest,rawPayment,{...policy,epoch:2n}));
 const other=await encode(unsignedDistribution(sale,expected===first?second:first));
 await assert.rejects(()=>reserveExact(worker,digest,Uint8Array.from(Buffer.from(other.transactionBcs,'base64')),policy));
 assert.equal(await reported(),'reviewed-no-payment');
 assert.equal(await reserveExact(worker,digest,rawPayment,policy),payment.digest);
 await assert.rejects(()=>reserveExact(worker,digest,rawPayment,policy));
 assert.equal(await reported(),'payment-unconfirmed');
 await assert.rejects(()=>rememberPayment(worker,digest,digest));
 assert.equal((await sweep(ctx)).results[0].state,'hold');
 const count=async()=>Number((await db.query('SELECT count(*) FROM nftree_referral_commissions WHERE transaction_id=$1',[digest])).rows[0].count);
 assert.equal(await count(),0);
 paid={chainIdentifier:chain,transaction:{...payment,effects:{status:'SUCCESS',
  checkpoint:{sequenceNumber:102,digest:'paid'},timestamp:new Date(Date.now()+40000).toISOString(),
  events:page([]),objectChanges:page(rows)}}};
 const bad=structuredClone(paid);
 bad.transaction.effects.objectChanges.nodes.at(-1).outputState.asMoveObject.contents.json.balance='1';
 await assert.rejects(()=>advance({...ctx,witness:async(q,v)=>v.digest===digest?receive(q,v):{data:bad}},digest));
 assert.equal(await count(),0);
 const race=await Promise.allSettled([advance(ctx,digest),advance(ctx,digest)]);
 assert(race.some(r=>r.value?.state==='settled'));
 assert.equal((await advance(ctx,digest)).state,'settled');
 assert.equal((await sweep(ctx)).results.length,0);
 assert.equal(await count(),expected?1:0);
 await db.query("UPDATE nftree_referral_sessions SET expires=now()-interval '1 second'");
 await denied(call({invite}));
 const ledger=await db.query('SELECT * FROM public.nftree_verified_sales WHERE digest=$1',[digest]);
 assert.equal(ledger.rowCount,1);
 assert.equal(ledger.rows[0].referral_mist,expected?'1000000000':'0');
 assert.equal(ledger.rows[0].payment,payment.digest);
 if(expected){
  const different=expected===first?second:first;
  const state={member:null,pending:null};
  assert.equal((await resolveBuyer(gateway,null,state,buyer,code(different))).recipient,expected);
  await assert.rejects(()=>resolveBuyer(gateway,null,{...state,member:{buyer,root:buyer,recipient:different}},buyer,null),/Conflicting/);
  console.error('Settled pool referral retained across links and conflicting permanent recipient held');
 }
 const all=(await reader.query(report)).rows;
 const settled=all.filter(r=>r.digest!==previewDigest);
 assert.equal(settled.length,['referred','permanent','direct','self'].indexOf(mode)+2);
 assert(settled.every(row=>row.state==='settled'));
 if(previewDigest){
  const preview=all.filter(row=>row.digest===previewDigest);
  assert.equal(preview.length,1);
  assert.equal(preview[0].state,'awaiting-consent');
  assert.equal(preview[0].proposed_payment,null);
  assert.equal(preview[0].verified_mist,'0');
 }
 const credits=await count();
 if(mode==='self'){
  for(const [address,amount] of [[first,'2000000000'],[second,'1000000000']]){
   const earnings=await worker.query(`SELECT network,asset,decimals,sum(amount_atomic)::text AS amount_atomic
    FROM nftree_referral_commissions WHERE code=$1 GROUP BY network,asset,decimals`,[code(address)]);
   assert.equal(earnings.rowCount,1);
   assert.equal(earnings.rows[0].amount_atomic,amount);
   assert.equal(earnings.rows[0].network,network);
  }
  console.error('Dashboard earnings query verified separate affiliate totals of 2 and 1 SUI');
  const totals=await summary(reader);
  assert.equal(totals.reduce((a,r)=>a+BigInt(r.earned_mist),0n),3000000000n);
  assert.equal(totals.reduce((a,r)=>a+r.count,0),6);
  console.error('Aggregate report verified for 3 SUI, five settlements, one unpaid preview');
  await Promise.all([gateway,worker,reader,db].map(pool=>pool.end()));
  const admin=new pg.Client({host,user:'fixture',database:'template1',port:Number(process.env.PGPORT)});
  await admin.connect();
  await admin.query('CREATE DATABASE recovered TEMPLATE postgres');
  await admin.end();
  const restored=new pg.Client(recovery);
  await restored.connect();
  try{
   assert.deepEqual((await restored.query(report)).rows,all);
   await assert.rejects(()=>restored.query('SELECT * FROM nftree_login_challenges'),e=>e.code==='42501');
   console.error('Isolated database copy matched '+settled.length+' settlements, one unpaid preview and preserved reporting restrictions');
  }finally{await restored.end()}
 }
 return {mode,official,reservation:'exact transaction only',report:'balanced',login:'verified',review:'verified',proposalCount:1,unconfirmed:'held',wrongAmount:'rejected',credits,replay:'settled'};
}
export function browserAuth({pins,origin,body,cookie}){
 const service=officialGateway({pool:gateway});
 return service(new Request('https://nftree.net/.netlify/functions/nftree-wallet-session',
  {method:'POST',headers:{origin,cookie,'Content-Type':'application/json'},body}),{ip:'192.0.2.1'});
}
export async function browserReview({pins,key,first,code,snapshot,url,wallet,origin,cookie,body}){
 await db.query('INSERT INTO nftree_affiliates(code,wallet) VALUES($1,$2) ON CONFLICT DO NOTHING',[code(first),first]);
 const handler=url.endsWith('/nftree-quote')?officialGateway:stagedGateway;
 const service=handler({pool:gateway,pins,snapshot:async w=>({...await snapshot(w),time:Date.now()}),
  sign:data=>key.sign(data),clientAddress:()=> 'browser',
  buildPoolDraft:async buyer=>{
   const {transaction}=await purchase(buyer,id);
   previewDigest=transaction.digest;
   return transaction.transactionBcs;
  }});
 return service(new Request(url,{method:'POST',headers:{origin,cookie,'x-nftree-wallet':wallet,'Content-Type':'application/json'},body}),{ip:'192.0.2.1'});
}
