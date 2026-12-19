import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const sql=name=>readFile('marketplace/pool-'+name+'.sql','utf8');
const first=async(db,q)=>(await db.query(q)).rows[0];

export async function rehearse(db) {
  assert.equal(process.env.NFTREE_CHECKOUT_FIXTURE,process.cwd());
  assert.equal(db.options.host,process.cwd());
  const [pre,up,post,down]=await Promise.all(['preflight','ledger','postflight','rollback'].map(sql));
  const before=await first(db,pre);
  assert.ok(before.can_create && before.can_trigger && before.can_reference);
  assert.equal(before.invalid_ids,'0');
  assert.ok(Number(before.selected_sales)>0);
  const other=await db.connect();
  try {
    await other.query('BEGIN');
    await other.query('LOCK TABLE nftree_primary_receipts IN ROW EXCLUSIVE MODE');
    await assert.rejects(db.query(up),{code:'55P03'});
    await other.query('ROLLBACK');
    assert.deepEqual(await first(db,pre),before);
    // Force a late DDL failure after the backfill. No partial installation may remain.
    await assert.rejects(db.query(up.replace('END; $install$;', "RAISE EXCEPTION 'fixture failure'; END; $install$;")),/fixture failure/);
    assert.deepEqual(await first(db,pre),before);
  } finally {
    await other.query('ROLLBACK');
    other.release();
  }
  await db.query(up);
  const installed=await first(db,post);
  assert.deepEqual(installed,{reviews:'0',receipts:'0',selected_sales:before.selected_sales,
    claims:before.selected_sales,mismatches:'0',credits:before.credits,bindings:before.bindings,enabled_triggers:'10'});
  await assert.rejects(db.query(up),{code:'42P07'});
  await db.query(down);
  assert.deepEqual(await first(db,pre),before);
  await db.query(up);
  assert.deepEqual(await first(db,post),installed);
  console.log('POOL PASS busy ledger, atomic failure, historical backfill, duplicate install, empty rollback and reinstall');
}

// Hold a selected-sale insert open on another connection. The pool must wait for
// that original, then succeed normally after the competing transaction rolls back.
export async function competingClaim(db,sale,id) {
  const a=await db.connect(),b=await db.connect();
  const insert=`INSERT INTO nftree_pool_receipts(digest,item,coin,sale) VALUES($1,$2,$3,$4)`;
  const values=s=>[s.digest,s.item,s.coin.objectId,s];
  try {
    const historical=await first(db,'SELECT item FROM nftree_primary_receipts LIMIT 1');
    await assert.rejects(db.query(insert,values({...sale,item:historical.item})),
      {code:'23505',constraint:'nftree_sold_originals_pkey'});
    await a.query('BEGIN');
    const nonce=id().slice(2);
    await a.query(`INSERT INTO nftree_primary_reviews(nonce,buyer,network,snapshot,expires_at)
      VALUES($1,$2,'sui:mainnet','{}',now()+interval '1 minute')`,[nonce,sale.buyer]);
    await a.query(`INSERT INTO nftree_primary_receipts(nonce,listing,item,digest,event_index,settled_at)
      VALUES($1,$2,$3,$4,0,now())`,[nonce,id(),sale.item,id()]);
    await b.query("BEGIN; SET LOCAL lock_timeout='300ms'");
    await assert.rejects(b.query(insert,values(sale)),{code:'55P03'});
  } finally {
    await b.query('ROLLBACK'); b.release();
    await a.query('ROLLBACK'); a.release();
  }
  console.log('POOL PASS historical original and concurrent cross-channel claim blocked');
}

export async function verifyHistory(db) {
  await assert.rejects(db.query(await sql('rollback')),/Ledger in use/);
  await assert.rejects(db.query('UPDATE nftree_pool_receipts SET payment_digest=NULL,settled_at=NULL'),/Invalid payment transition/);
  await assert.rejects(db.query('TRUNCATE nftree_sold_originals'),/immutable/);
  await assert.rejects(db.query('DELETE FROM nftree_pool_receipts'),/immutable/);
  await assert.rejects(db.query('UPDATE nftree_pool_reviews SET proof=NULL,accepted_at=NULL'),/initial consent/);
  const after=await first(db,await sql('postflight'));
  assert.equal(after.mismatches,'0');
  assert.equal(after.receipts,'3');
  assert.equal(after.reviews,'3');
  console.log('POOL PASS occupied rollback refused, immutable consent and receipts, claim parity');
}
