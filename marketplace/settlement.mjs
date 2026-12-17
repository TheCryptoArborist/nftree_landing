// Explicit, bounded polling only. No automatic registration or scheduled jobs.
import { isDeepStrictEqual } from 'node:util';
import { reconcile, settlementScope } from './checkout.mjs';

async function inspect(client,scope,sequence,previous) {
  const {chainIdentifier}=await client.getChainIdentifier();
  if (client.network!=='mainnet' || !scope.chain || chainIdentifier!==scope.chain)
    throw Error('Unexpected settlement network');
  const ledger=client.ledgerService;
  const {checkpointHeight}=await ledger.getServiceInfo({},{timeout:10000}).response;
  if (typeof checkpointHeight!=='bigint' || checkpointHeight<sequence-1n) throw Error('Checkpoint provider behind');
  if (checkpointHeight<sequence) return null;
  const {checkpoint:c}=await ledger.getCheckpoint({
    checkpointId:{oneofKind:'sequenceNumber',sequenceNumber:sequence},
    readMask:{paths:['sequence_number','digest','summary.previous_digest','summary.content_digest',
      'contents.digest','contents.transactions','transactions.digest','transactions.effects.digest',
      'transactions.effects.events_digest','transactions.events.digest','transactions.events.events.event_type']}
  },{timeout:15000}).response;
  if (c?.sequenceNumber!==sequence || !c.digest || c.summary?.previousDigest!==previous ||
      !c.contents?.digest || c.summary.contentDigest!==c.contents.digest ||
      !Array.isArray(c.transactions) || c.transactions.length!==c.contents.transactions.length)
    throw Error('Checkpoint continuity or coverage mismatch');
  const sales=[],seen=new Set();
  for (const [i,tx] of c.transactions.entries()) {
    const entry=c.contents.transactions[i];
    if (!entry.transaction || seen.has(entry.transaction) || tx.digest!==entry.transaction ||
        !entry.effects || tx.effects?.digest!==entry.effects ||
        tx.effects.eventsDigest!==tx.events?.digest) throw Error('Incomplete transaction data');
    seen.add(tx.digest);
    if (!tx.effects.eventsDigest && !tx.events) continue;
    if (!tx.effects.eventsDigest || !tx.events?.events?.length) throw Error('Missing events');
    for (const [index,event] of tx.events.events.entries()) {
      if (!event.eventType) throw Error('Missing event type');
      if (event.eventType===scope.packageId+'::primary::Sale') sales.push({digest:tx.digest,index});
    }
  }
  return {digest:c.digest,contents:c.contents.digest,transactions:c.transactions.map(t=>[
    t.digest,t.effects.digest,t.effects.eventsDigest,t.events?.events.map(e=>e.eventType)
  ]),sales};
}

export async function advanceCheckpoint({pool,sql,client,witness}) {
  const scope=settlementScope();
  if (!witness || client===witness || client.ledgerService===witness.ledgerService)
    throw Error('Independent checkpoint witness required');
  const keys=[scope.chain,scope.packageId,scope.market];
  const where='chain_id=$1 AND package_id=$2 AND market_id=$3';
  const {rows:[cursor]}=await pool.query('SELECT sequence,digest FROM nftree_settlement_cursor WHERE '+where,keys);
  if (!cursor?.digest) throw Error('Verified checkpoint anchor required');
  const sequence=BigInt(cursor.sequence)+1n;
  const match=where+' AND sequence=$4 AND digest=$5';
  const args=[...keys,cursor.sequence,cursor.digest];
  try {
    const [first,second]=await Promise.all([client,witness].map(c=>inspect(c,scope,sequence,cursor.digest)));
    if (!first || !second) return {state:'waiting',next:String(sequence)};
    if (!isDeepStrictEqual(first,second)) throw Error('Checkpoint witnesses disagree');
    // Receipt insertion is idempotent. On interruption replay the full checkpoint.
    for (const {digest,index} of first.sales) await reconcile(sql,client,digest,index,witness);
    const update=await pool.query(`UPDATE nftree_settlement_cursor
      SET sequence=sequence+1,digest=$6,changed_at=clock_timestamp(),failures=0 WHERE ${match}`,[...args,first.digest]);
    return update.rowCount===1 ? {state:'advanced',sequence:String(sequence),sales:first.sales.length}
      : {state:'superseded'};
  } catch (error) {
    await pool.query(`UPDATE nftree_settlement_cursor SET failures=failures+1,last_failure=clock_timestamp()
      WHERE ${match}`,args);
    throw error;
  }
}
