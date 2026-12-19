import { Ed25519PublicKey } from '@mysten/sui/keypairs/ed25519';
import { createHash } from 'node:crypto';
import { allocation, payouts } from '../public/marketplace/allocation.js';
import { SUI_NETWORK, suiLinkSeed, orderConsent, proofText } from '../public/marketplace/protocol.js';

import { isValidPersonalMessageSignature } from '@mysten/sui/verify';
import { isDeepStrictEqual } from 'node:util';
import { checkedDraft, orderBytes } from '../src/primary-order.js';
export {orderBytes};
import { bcs } from '@mysten/sui/bcs';
import { NFTREE_TYPE } from '../netlify/functions/grove-core.mjs';

export const address = value => typeof value === 'string' && /^0x[a-f0-9]{64}$/.test(value);
const excluded = '0xd004b6085b247f51223ccccfa9a293496f1b0fe86ddfd3258632e7cc4df24ce0';
const sha256 = value => createHash('sha256').update(value).digest('hex');
const keyHex = value => {
  if (Array.isArray(value) && value.length===32 && value.every(n=>Number.isInteger(n)&&n>=0&&n<=255))
    return Buffer.from(value).toString('hex');
  if (typeof value==='string' && /^[A-Za-z0-9+/]{43}=$/.test(value))
    return Buffer.from(value,'base64').toString('hex');
  throw Error('Missing verification key');
};
const objectId = value => value?.id?.id ?? value?.id ?? value;
const mist = value => typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value)
  && BigInt(value) < 2n ** 64n;

// Only reviewed listing IDs and their expected original IDs are admitted.
export async function inventory(client, config) {
  const { packageId, marketId, listings } = config;
  if (!/^[a-f0-9]{64}$/.test(config.publicKey) || !/^[a-f0-9]{64}$/.test(config.verifier)
      || config.publicKey===config.verifier || !mist(config.generation) || !address(packageId) || !address(marketId) || !Array.isArray(listings)
      || new Set(listings.map(x => x.listing)).size !== listings.length || listings.some(x => !address(x.listing) || !address(x.item) ||
        x.item===excluded || typeof x.fixed!=='boolean' || !/^[a-f0-9]{64}$/.test(x.evidenceHash))
      || new Set(listings.map(x => x.item)).size !== listings.length) throw Error('Invalid manifest');
  const {chainIdentifier} = await client.getChainIdentifier();
  if (!config.chainIdentifier || chainIdentifier !== config.chainIdentifier || client.network !== 'mainnet') throw Error('Wrong Sui network');
  // Reserve one RPC slot for the pinned market on every page.
  const offers = [];
  for (let offset = 0; offset < listings.length; offset += 49) {
    offers.push(...await inventoryPage(client, config, listings.slice(offset, offset + 49)));
  }
  return offers;
}

async function inventoryPage(client, config, listings) {
  const { packageId, marketId } = config;
  const { objects: [market, ...objects] } = await client.getObjects({
    objectIds: [marketId, ...listings.map(x => x.listing)],
    include: { json: true }, signal: AbortSignal.timeout(10000),
  });
  if (objects.length !== listings.length) throw Error('Incomplete inventory');
  if (market?.type !== packageId+'::primary::Market' || market.objectId !== marketId
      || !market.owner?.Shared || market.json?.paused !== false || market.json.confirmed!==15
      || market.json.generation!==config.generation || keyHex(market.json.authority)!==config.publicKey
      || keyHex(market.json.verifier)!==config.verifier) throw Error('Market unavailable');
  const offers = objects.flatMap((object, i) => {
    if (object instanceof Error) return [];
    const fields = object.json;
    if (object.type !== packageId+'::primary::Listing<'+NFTREE_TYPE+'>'
        || object.objectId !== listings[i].listing || !object.owner?.Shared
        || fields?.evidence !== '0x'+listings[i].evidenceHash
        || objectId(fields?.item) !== listings[i].item
        || !mist(fields.price) || !mist(fields.revision) || BigInt(fields.price) === 0n
        || BigInt(fields.price) % 200n || typeof fields.fixed !== 'boolean'
        || fields.fixed !== listings[i].fixed || (fields.fixed && fields.price !== '25000000000')) throw Error('Unverified offer');
    return [{
      listing: object.objectId, id: listings[i].item, number: fields.item.number,
      image: fields.item.image_url, rarity: fields.item.rarity, price: fields.price,
      revision: fields.revision, fixed: fields.fixed,
    }];
  });
  return offers;
}

// Only a reviewed source change can admit a deployed vault and original IDs.
const approved = null;
export const catalog = client => approved ? inventory(client,approved) : Promise.resolve([]);

export async function review(client,selection) {
  const offers = await catalog(client);
  const item = offers.find(x=>x.listing === selection?.listing);
  if (!item || item.price !== selection.price || item.id !== selection.id ||
      item.revision !== selection.revision || item.fixed !== selection.fixed)
    throw Error('Listing unavailable');
  return {market:approved.marketId, generation:approved.generation, listing:item.listing, id:item.id, price:item.price,
    fixed:item.fixed, revision:item.revision};
}

export async function saveReview(sql,client,buyer,nonce,previous) {
  const item = await review(client,previous);
  if (previous.market !== item.market || previous.generation !== item.generation) return null;
  const [active] = await sql`SELECT t.code,t.expires_at,t.permanent,w.address
    FROM nftree_effective_bindings t LEFT JOIN nftree_referral_wallets w USING(network,code)
    WHERE t.buyer=${buyer} AND t.network=${SUI_NETWORK}`;
  if (active && (!address(active.address) || active.address === buyer ||
      createHash('sha256').update(suiLinkSeed(active.address)).digest('hex') !== active.code))
    throw Error('Invalid referral');
  const recipient = active?.address ?? null;
  const current = {...item,code:active?.code ?? null, recipient,
    permanent:active?.permanent === true, until:active && !active.permanent ? new Date(active.expires_at).toISOString() : null,
    legs:payouts(item.price,recipient)};
  // Recheck the active binding within the write.
  const expires = Math.min(Date.now()+110000,current.until ? Date.parse(current.until) : Infinity);
  if (expires <= Date.now()+5000) return null;
  const [saved] = await sql`INSERT INTO nftree_primary_reviews
      (nonce,buyer,network,code,snapshot,expires_at)
    SELECT ${nonce},${buyer},${SUI_NETWORK},${current.code},${JSON.stringify(current)}::jsonb,
      ${new Date(expires).toISOString()}::timestamptz
    WHERE (SELECT jsonb_build_array(code,permanent,expires_at IS NULL) FROM nftree_effective_bindings
      WHERE buyer=${buyer} AND network=${SUI_NETWORK}) IS NOT DISTINCT FROM
      ${active ? JSON.stringify([current.code,current.permanent,current.until===null]) : null}::jsonb
    RETURNING nonce`;
  return saved ? {...current,buyer,nonce,expires} : null;
}

// Independently reconstruct the same unsigned draft the buyer will see.
async function draft(client,order,signature,counterSignature) {
  const envelope = {nonce:order.nonce,issued:order.issued,
    signature:Buffer.from(signature).toString('hex'),counterSignature:Buffer.from(counterSignature).toString('hex')};
  const transaction = await checkedDraft(approved,order.buyer,order,envelope);
  const offers = await catalog(client);
  if (!offers.some(x=>['listing','id','fixed','price','revision'].every(k=>x[k]===order[k])))
    throw Error('Refresh the listing');
  return {transaction,envelope};
}

const Sale = bcs.struct('Sale',{
  nonce:bcs.Address, settled:bcs.u64(), market:bcs.Address,generation:bcs.u64(),revision:bcs.u64(),listing:bcs.Address, id:bcs.Address,
  buyer:bcs.Address, price:bcs.u64(), fixed:bcs.bool(), recipient:bcs.option(bcs.Address),
  referral:bcs.u64(), treasury:bcs.u64(), donation:bcs.u64(), developer:bcs.u64(),
});
const Payout = bcs.struct('Payout',{
  listing:bcs.Address,address:bcs.Address,amount:bcs.u64(),leg:bcs.u8(),
});

// Internal reconciliation only. Re-fetch evidence from the pinned Sui provider.
// No browser-supplied event fields, amounts or payment status are trusted.
export async function reconcile(sql,client,digest,index,witness) {
  if (!approved || !Number.isSafeInteger(index) || index<0) throw Error('Settlement inactive');
  if (client.network!=='mainnet' || !approved.chainIdentifier ||
      (await client.getChainIdentifier()).chainIdentifier!==approved.chainIdentifier)
    throw Error('Wrong settlement network');
  const query={digest,include:{events:true,effects:true}};
  const {Transaction:tx}=await client.getTransaction(query);
  if (witness) {
    const {Transaction:other}=await witness.getTransaction(query);
    const evidence=t=>[t?.digest,t?.status?.success,t?.events,t?.effects?.changedObjects];
    if (!isDeepStrictEqual(evidence(tx),evidence(other))) throw Error('Settlement evidence differs');
  }
  const type = approved.packageId+'::primary::';
  if (!tx?.status.success || tx.digest !== digest || tx.events[index]?.eventType !== type+'Sale')
    throw Error('Sale not finalized');
  const sale = Sale.parse(tx.events[index].bcs);
  const nonce = sale.nonce.slice(2);
  const [record] = await sql`SELECT r.buyer,r.snapshot,r.code,o.issued_ms,o.expires_ms,o.payload_hash,
      o.signature,o.counter_signature,o.buyer_proof
    FROM nftree_primary_reviews r JOIN nftree_primary_orders o USING(nonce,buyer)
    WHERE nonce=${nonce} AND network=${SUI_NETWORK} AND o.signature IS NOT NULL
      AND o.listing=(r.snapshot->>'listing') AND o.generation::text=(r.snapshot->>'generation')
      AND o.expires_ms=floor(extract(epoch FROM r.expires_at)*1000)`;
  const snapshot = record?.snapshot;
  if (!snapshot || snapshot.market !== approved.marketId || sale.buyer !== record.buyer ||
      Number(sale.settled) < Number(record.issued_ms) || Number(sale.settled) >= Number(record.expires_ms) ||
      record.payload_hash!==sha256(orderBytes({...snapshot,nonce,buyer:record.buyer,
        issued:Number(record.issued_ms),expires:Number(record.expires_ms)})) ||
      !['id','listing','price','fixed','recipient','market','generation','revision'].every(k=>sale[k]===snapshot[k]) ||
      !tx.effects.changedObjects.some(x=>x.objectId===sale.id && x.outputOwner?.AddressOwner===sale.buyer))
    throw Error('Order or delivery mismatch');
  // Verify the original evidence even for delayed or replayed receipts.
  // Fail closed on a key rotation until the previous generation is pinned.
  const keys = sale.generation===approved.generation ? approved :
    approved.retiredGenerations?.find(x=>x.generation===sale.generation);
  const original = {...snapshot,nonce,buyer:record.buyer,issued:Number(record.issued_ms),
    expires:Number(record.expires_ms)};
  const bytes=orderBytes(original);
  if (!keys || keys.publicKey===keys.verifier ||
      !await new Ed25519PublicKey(Buffer.from(keys.publicKey,'hex')).verify(bytes,Buffer.from(record.signature,'hex')) ||
      !await new Ed25519PublicKey(Buffer.from(keys.verifier,'hex')).verify(bytes,Buffer.from(record.counter_signature,'hex')) ||
      !await isValidPersonalMessageSignature(new TextEncoder().encode(orderConsent(original)),
        record.buyer_proof,{address:record.buyer,client}))
    throw Error('Invalid settlement authorization');
  if (record.code!==snapshot.code || sale.recipient===sale.buyer ||
      record.code!==(sale.recipient===null ? null : sha256(suiLinkSeed(sale.recipient))) ||
      (sale.recipient!==null && !(snapshot.permanent ? snapshot.until===null : Date.parse(snapshot.until)>=original.expires)) ||
      !isDeepStrictEqual(snapshot.legs,payouts(sale.price,sale.recipient)))
    throw Error('Settlement referral mismatch');
  const expected = allocation(sale.price,sale.recipient !== null);
  const legs = payouts(sale.price,sale.recipient);
  const paid = tx.events.filter(e=>e.eventType===type+'Payout').map(e=>Payout.parse(e.bcs))
    .filter(e=>e.listing===sale.listing);
  if (!['treasury','donation','referral','developer'].every(k=>sale[k]===expected[k]) ||
      paid.length!==legs.length || !legs.every(x=>paid.some(y=>x.leg===y.leg &&
        x.amount===y.amount && x.address===y.address))) throw Error('Payout mismatch');
  const settled = new Date(Number(sale.settled)).toISOString();
  const receipts = await sql`WITH receipt AS (
    INSERT INTO nftree_primary_receipts(nonce,listing,item,digest,event_index,settled_at)
    VALUES (${nonce},${sale.listing},${sale.id},${digest},${index},${settled})
    ON CONFLICT(nonce) DO NOTHING RETURNING *
  ), commission AS (
    INSERT INTO nftree_referral_commissions
      (network,transaction_id,event_index,code,recipient,asset,decimals,amount_atomic,settled_at)
    SELECT 'sui:mainnet',digest,event_index,${record.code},${sale.recipient},'0x2::sui::SUI',
      9,${sale.referral}::numeric,settled_at FROM receipt WHERE ${sale.recipient}::text IS NOT NULL
  ) SELECT digest,event_index FROM receipt`;
  if (receipts.length) return receipts;
  const prior = await sql`SELECT digest,event_index FROM nftree_primary_receipts
    WHERE nonce=${nonce} AND digest=${digest} AND event_index=${index}
      AND listing=${sale.listing} AND item=${sale.id}`;
  if (!prior.length) throw Error('Conflicting receipt. Quarantine this order.');
  return prior;
}

// Reconstruct the enrollment text. An expiry bounds the enrollment request,
// not the lifetime of a correctly signed, recorded referral.
export async function verifyEnrollment(db,client,buyer,code,recipient) {
  const {rows} = await db.query(`SELECT p.* FROM nftree_buyer_bindings b
    JOIN nftree_buyer_bindings p ON p.network=b.network AND p.buyer IN (b.buyer,b.root_wallet)
    WHERE b.network='sui:mainnet' AND b.buyer=$1`,[buyer]);
  const member=rows.find(x=>x.buyer===buyer);
  const root=rows.find(x=>x.buyer===member?.root_wallet);
  if (!root || !address(root.buyer) || root.root_wallet!==root.buyer ||
      rows.length!==(root.buyer===buyer ? 1 : 2)) throw Error('Missing enrollment');
  for (const row of rows) {
    const link=row.buyer!==root.buyer;
    const expires=/^Expires (\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)$/m.exec(row.message)?.[1];
    if (!expires || !(Date.parse(expires)>new Date(row.confirmed_at).getTime()) ||
        row.root_network!==SUI_NETWORK || row.code!==code || row.recipient!==recipient ||
        row.buyer===recipient || row.root_wallet!==root.buyer ||
        row.message!==proofText({wallet:row.buyer,root:root.buyer,purpose:link?'link':'bind',
          code,recipient,nonce:row.nonce,expires}))
      throw Error('Invalid enrollment');
    const bytes=new TextEncoder().encode(row.message);
    if (!await isValidPersonalMessageSignature(bytes,row.buyer_signature,{address:row.buyer,client}) ||
        (link && !await isValidPersonalMessageSignature(bytes,row.root_signature,{address:root.buyer,client})))
      throw Error('Unverified enrollment');
  }
}

async function verifiedTerms(db,client,r,nonce,buyerProof) {
  const {buyer,snapshot:s} = r;
  const selection = await review(client,s);
  const {rows:[binding]} = await db.query(`SELECT t.code,t.expires_at,t.permanent FROM nftree_effective_bindings t
    WHERE t.network='sui:mainnet' AND t.buyer=$1`,[buyer]);
  let recipient=null;
  if (binding) {
    const {rows:[wallet]} = await db.query(`SELECT w.address FROM nftree_referral_wallets w
      JOIN nftree_affiliates a USING(code) WHERE w.network='sui:mainnet' AND w.code=$1
      AND a.wallet=w.address`,[binding.code]);
    if (!address(wallet?.address) || wallet.address===buyer ||
        sha256(suiLinkSeed(wallet.address))!==binding.code) throw Error('Invalid binding');
    recipient=wallet.address;
    if (binding.permanent) await verifyEnrollment(db,client,buyer,binding.code,recipient);
  }
  const expected = {...selection,recipient,code:binding?.code ?? null,
    permanent:binding?.permanent === true, until:binding && !binding.permanent ? new Date(binding.expires_at).toISOString() : null,legs:payouts(selection.price,recipient)};
  const expires = new Date(r.expires_at).getTime();
  if (r.code!==expected.code || !isDeepStrictEqual(s,expected) ||
      (binding && !binding.permanent && expires>Date.parse(expected.until))) throw Error('Review changed. Request new consent.');
  const order={...expected,buyer,nonce,expires};
  if (!await isValidPersonalMessageSignature(new TextEncoder().encode(orderConsent(order)),
      buyerProof,{address:buyer,client})) throw Error('Buyer consent required');
  return order;
}

// Run independently inside each isolated signer before authorizing bytes.
// The caller supplies only a nonce. Each deployment pins its own reviewed
// manifest, mainnet provider and read access to committed reservations.
export async function authorizedBytes(pool,client,nonce) {
  if (!approved || typeof nonce!=='string' || !/^[a-f0-9]{64}$/.test(nonce)) throw Error('Authorization disabled');
  const {rows:[r]}=await pool.query(`SELECT r.*,o.issued_ms,o.expires_ms,o.buyer_proof,o.payload_hash
    FROM nftree_primary_reviews r JOIN nftree_primary_orders o USING(nonce,buyer)
    WHERE nonce=$1 AND r.network='sui:mainnet' AND o.signature IS NULL
      AND o.listing=(r.snapshot->>'listing') AND o.generation::text=(r.snapshot->>'generation')
      AND r.expires_at>clock_timestamp()`,[nonce]);
  if (!r) throw Error('Missing reservation');
  const order=await verifiedTerms(pool,client,r,nonce,r.buyer_proof);
  order.issued=Number(r.issued_ms);
  const bytes=orderBytes(order);
  if (Number(r.expires_ms)!==order.expires || order.issued>Date.now() ||
      order.issued<new Date(r.created_at).getTime() || order.expires<=Date.now() ||
      order.expires-order.issued>120000 || sha256(bytes)!==r.payload_hash)
    throw Error('Reservation mismatch');
  return bytes;
}

// Internal only. Call with a trusted database pool and independently operated
// signers. The public handler receives no private keys or signer URLs.
export async function issueReviewedOrder(pool,client,nonce,buyerProof,issuer,verifier,expectedBuyer) {
  if (!approved || typeof nonce!=='string' || !/^[a-f0-9]{64}$/.test(nonce) || typeof buyerProof!=='string' ||
      buyerProof.length>8192 || issuer===verifier) throw Error('Issuance unavailable');
  const db = await pool.connect();
  let order, hash;
  try {
    await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    await db.query("SET LOCAL lock_timeout='2s'");
    await db.query("SET LOCAL idle_in_transaction_session_timeout='20s'");
    const {rows:[r]} = await db.query(`SELECT * FROM nftree_primary_reviews
      WHERE nonce=$1 AND network='sui:mainnet' AND expires_at>clock_timestamp() FOR UPDATE`,[nonce]);
    if (!r) throw Error('Review expired');
    const {buyer,snapshot:s} = r;
    if (!address(expectedBuyer) || expectedBuyer!==buyer) throw Error('Buyer mismatch');
    for (const lock of ['primary/buyer/'+buyer,'primary/listing/'+s.listing])
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[lock]);
    order = await verifiedTerms(db,client,r,nonce,buyerProof);
    const {expires}=order;
    const {rows:[time]}=await db.query('SELECT floor(extract(epoch FROM clock_timestamp())*1000)::bigint AS ms');
    order.issued=Number(time.ms);
    if (expires-order.issued<5000 || expires-order.issued>120000) throw Error('Refresh review');
    hash=sha256(orderBytes(order));
    const reserved=await db.query(`INSERT INTO nftree_primary_orders
      (nonce,buyer,listing,generation,issued_ms,expires_ms,payload_hash,buyer_proof)
      SELECT $1,$2,$3,$4,$5,$6,$7,$8 WHERE NOT EXISTS (
        SELECT 1 FROM nftree_primary_orders WHERE (buyer=$2 OR listing=$3) AND expires_ms>$5
      ) ON CONFLICT DO NOTHING RETURNING nonce`,[nonce,buyer,s.listing,s.generation,order.issued,expires,hash,buyerProof]);
    if (reserved.rows.length!==1) throw Error('Duplicate or overlapping order');
    await db.query('COMMIT');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }

  // Commit before requesting any signatures. A failed request cannot be
  // retried with new terms or silently fall back to an unreferred order.
  // Each isolated signer loads the reservation by nonce and reconstructs it.
  const [sig,second]=await Promise.all([issuer(nonce),verifier(nonce)]);
  const tx = await draft(client,order,sig,second);
  const saved = await pool.query(`UPDATE nftree_primary_orders SET signature=$2,counter_signature=$3
    WHERE nonce=$1 AND payload_hash=$4 AND signature IS NULL
      AND expires_ms>extract(epoch FROM clock_timestamp())*1000 RETURNING nonce`,
    [nonce,Buffer.from(sig).toString('hex'),Buffer.from(second).toString('hex'),hash]);
  if (!saved.rows.length || order.expires<=Date.now()) throw Error('Authorization expired');
  return tx;
}

// Signer keys are always derived from this process's reviewed manifest.
export function signerKey(role) {
  if (!approved || approved.publicKey===approved.verifier) return null;
  return role==='issuer' ? approved.publicKey : role==='verifier' ? approved.verifier : null;
}

export function settlementScope() {
  if (!approved) throw Error('Settlement inactive');
  return {chain:approved.chainIdentifier,market:approved.marketId,packageId:approved.packageId};
}
