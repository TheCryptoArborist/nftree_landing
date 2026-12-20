// Only copied into the existing NFTree.net disposable PostgreSQL suite.
import assert from 'node:assert/strict';
import {recoverSignedPurchases} from './marketplace/pool-recovery-job.mjs';

export async function recoveryDb(ctx,digest,data){
 assert.equal(process.env.NFTREE_CHECKOUT_FIXTURE,process.cwd());
 assert.equal(ctx.db.options.host,process.cwd());
 const conn=await ctx.db.connect();
 const old=globalThis.fixture.poolReaders;
 try{
  await conn.query('BEGIN');
  const {rows:[review]}=await conn.query('SELECT expires_at FROM nftree_pool_reviews WHERE digest=$1',[digest]);
  const end=+review.expires_at,first=Math.ceil(end/300000)*300000;
  let tick=first-300000;
  const db={query(sql,params){
   if(sql.includes('statement_timestamp()')){
    return conn.query(sql.replace('statement_timestamp()','$3::timestamptz'),[...params,new Date(tick)]);
   }
   return conn.query(sql,params);
  }};
  const run=()=>recoverSignedPurchases({db,client:ctx.client});
  delete globalThis.fixture.poolReaders;
  assert.deepEqual(await run(),{disabled:true});
  const readers={read:ctx.read,witness:ctx.witness};
  globalThis.fixture.poolReaders=readers;
  const empty={created:0,existing:0,unresolved:0,lastAttempt:0,overflow:false};
  assert.deepEqual(await run(),empty);
  tick=first;
  readers.witness=async()=>{throw Error('Simulated outage')};
  assert.deepEqual(await run(),{...empty,unresolved:1});
  tick=first+300000;
  const late=structuredClone(data);
  late.transaction.effects.timestamp=new Date(end+1).toISOString();
  readers.read=async()=>({data:late});
  readers.witness=async()=>({data:structuredClone(late)});
  assert.deepEqual(await run(),{...empty,unresolved:1});
  tick=first+3*300000;
  readers.read=ctx.read;
  assert.deepEqual(await run(),{...empty,unresolved:1});
  tick=first+12*300000;
  readers.witness=ctx.witness;
  assert.deepEqual(await run(),{...empty,created:1});
  assert.deepEqual(await run(),empty);
  assert.equal((await conn.query('SELECT digest FROM nftree_pool_receipts WHERE digest=$1 AND payment_digest IS NULL',[digest])).rowCount,1);
  assert.equal((await conn.query('SELECT transaction_id FROM nftree_referral_commissions WHERE transaction_id=$1',[digest])).rowCount,0);
 }finally{
  if(old)globalThis.fixture.poolReaders=old;
  else delete globalThis.fixture.poolReaders;
  try{await conn.query('ROLLBACK')}finally{conn.release()}
 }
 assert.equal((await ctx.db.query('SELECT digest FROM nftree_pool_receipts WHERE digest=$1',[digest])).rowCount,0);
 console.log('POOL PASS signed review recovered after outage without wallet, resubmission or payment');
}
