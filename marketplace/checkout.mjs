import { Transaction } from '@mysten/sui/transactions';
import { bcs } from '@mysten/sui/bcs';
import { NFTREE_TYPE } from '../netlify/functions/grove-core.mjs';

export const address = value => typeof value === 'string' && /^0x[a-f0-9]{64}$/.test(value);
const objectId = value => value?.id?.id ?? value?.id ?? value;
const mist = value => typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value)
  && BigInt(value) < 2n ** 64n;

// Only reviewed listing IDs and their expected original IDs are admitted.
export async function inventory(client, config) {
  const { packageId, marketId, listings } = config;
  if (!address(packageId) || !address(marketId) || !Array.isArray(listings)
      || new Set(listings.map(x => x.listing)).size !== listings.length || listings.length > 49 || listings.some(x => !address(x.listing) || !address(x.item))
      || new Set(listings.map(x => x.item)).size !== listings.length) throw Error('Invalid manifest');
  const { objects: [market, ...objects] } = await client.getObjects({
    objectIds: [marketId, ...listings.map(x => x.listing)],
    include: { json: true }, signal: AbortSignal.timeout(10000),
  });
  if (market?.type !== packageId+'::primary::Market' || market.objectId !== marketId
      || !market.owner?.Shared || market.json?.paused !== false) throw Error('Market unavailable');
  const offers = objects.flatMap((object, i) => {
    if (object instanceof Error) return [];
    const fields = object.json;
    if (object.type !== packageId+'::primary::Listing<'+NFTREE_TYPE+'>'
        || object.objectId !== listings[i].listing || !object.owner?.Shared
        || objectId(fields?.item) !== listings[i].item
        || !mist(fields.price) || !mist(fields.revision) || BigInt(fields.price) === 0n
        || BigInt(fields.price) % 200n || typeof fields.fixed !== 'boolean'
        || (fields.fixed && fields.price !== '25000000000')) throw Error('Unverified offer');
    return [{
      listing: object.objectId, id: listings[i].item, number: fields.item.number,
      image: fields.item.image_url, rarity: fields.item.rarity, price: fields.price,
      revision: fields.revision, fixed: fields.fixed,
    }];
  });
  return offers;
}

import { Ed25519PublicKey } from '@mysten/sui/keypairs/ed25519';
import { createHash } from 'node:crypto';
import { allocation, payouts } from '../public/marketplace/allocation.js';
import { SUI_NETWORK, suiLinkSeed } from '../public/marketplace/protocol.js';

// Only a reviewed source change can admit a deployed vault and original IDs.
const approved = null;
export const catalog = client => approved ? inventory(client,approved) : Promise.resolve([]);

export async function review(client,selection) {
  const offers = await catalog(client);
  const item = offers.find(x=>x.listing === selection?.listing);
  if (!item || item.price !== selection.price || item.id !== selection.id ||
      item.revision !== selection.revision || item.fixed !== selection.fixed)
    throw Error('Listing unavailable');
  return {market:approved.marketId, listing:item.listing, id:item.id, price:item.price,
    fixed:item.fixed, revision:item.revision};
}

export async function saveReview(sql,client,buyer,nonce,previous) {
  const item = await review(client,previous);
  if (previous.market !== item.market) return null;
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
    WHERE (SELECT code FROM nftree_effective_bindings WHERE buyer=${buyer} AND network=${SUI_NETWORK}
        ) IS NOT DISTINCT FROM ${current.code}::text
    RETURNING nonce`;
  return saved ? {...current,buyer,nonce,expires} : null;
}

const Order = bcs.struct('Order',{
  domain:bcs.vector(bcs.u8()),market:bcs.Address,listing:bcs.Address,item:bcs.Address,
  buyer:bcs.Address,price:bcs.u64(),revision:bcs.u64(),referrer:bcs.option(bcs.Address),
  expires:bcs.u64(),nonce:bcs.Address,
});

export function orderBytes(order) {
  return Order.serialize({...order,domain:Array.from(new TextEncoder().encode('nftree.net/sui:mainnet/primary/v1')),
    item:order.id,referrer:order.recipient,nonce:'0x'+order.nonce}).toBytes();
}

// For a future isolated order authority. No key, signing or submission here.
export async function draft(client,order,signature) {
  if (!approved || order.market !== approved.marketId || !address(order.buyer) ||
      order.recipient === order.buyer || !Number.isSafeInteger(order.expires) ||
      order.expires <= Date.now() || order.expires > Date.now()+120000 ||
      !await new Ed25519PublicKey(approved.publicKey).verify(orderBytes(order),signature))
    throw Error('Unauthorized order');
  const offers = await catalog(client);
  if (!offers.some(x=>['listing','id','fixed','price','revision'].every(k=>x[k]===order[k])))
    throw Error('Refresh the listing');
  const tx = new Transaction();
  tx.setSender(order.buyer);
  const [payment] = tx.splitCoins(tx.gas,[tx.pure.u64(order.price)]);
  tx.moveCall({
    target:approved.packageId+'::primary::buy',typeArguments:[NFTREE_TYPE],
    arguments:[tx.object(order.market),tx.object(order.listing),tx.pure.u64(order.revision),
      payment,tx.pure.option('address',order.recipient),tx.pure.u64(order.expires),
      tx.pure.address('0x'+order.nonce),tx.pure.vector('u8',Array.from(signature)),tx.object.clock()],
  });
  return tx.getData();
}

const Sale = bcs.struct('Sale',{
  nonce:bcs.Address, settled:bcs.u64(), listing:bcs.Address, id:bcs.Address,
  buyer:bcs.Address, price:bcs.u64(), fixed:bcs.bool(), recipient:bcs.option(bcs.Address),
  referral:bcs.u64(), treasury:bcs.u64(), donation:bcs.u64(), developer:bcs.u64(),
});
const Payout = bcs.struct('Payout',{
  listing:bcs.Address,address:bcs.Address,amount:bcs.u64(),leg:bcs.u8(),
});

// Internal reconciliation only. Re-fetch evidence from the pinned Sui provider.
// No browser-supplied event fields, amounts or payment status are trusted.
export async function reconcile(sql,client,digest,index) {
  if (!approved || !Number.isSafeInteger(index) || index<0) throw Error('Settlement inactive');
  const {Transaction:tx} = await client.getTransaction({digest,include:{events:true,effects:true}});
  const type = approved.packageId+'::primary::';
  if (!tx?.status.success || tx.digest !== digest || tx.events[index]?.eventType !== type+'Sale')
    throw Error('Sale not finalized');
  const sale = Sale.parse(tx.events[index].bcs);
  const nonce = sale.nonce.slice(2);
  const [record] = await sql`SELECT buyer,snapshot,code,expires_at FROM nftree_primary_reviews
    WHERE nonce=${nonce} AND network=${SUI_NETWORK}`;
  const snapshot = record?.snapshot;
  if (!snapshot || snapshot.market !== approved.marketId || sale.buyer !== record.buyer ||
      Number(sale.settled) >= Date.parse(record.expires_at) ||
      !['id','listing','price','fixed','recipient'].every(k=>sale[k]===snapshot[k]) ||
      !tx.effects.changedObjects.some(x=>x.objectId===sale.id && x.outputOwner?.AddressOwner===sale.buyer))
    throw Error('Order or delivery mismatch');
  const expected = allocation(sale.price,sale.recipient !== null);
  const legs = payouts(sale.price,sale.recipient);
  const paid = tx.events.filter(e=>e.eventType===type+'Payout').map(e=>Payout.parse(e.bcs))
    .filter(e=>e.listing===sale.listing);
  if (!['treasury','donation','referral','developer'].every(k=>sale[k]===expected[k]) ||
      paid.length!==legs.length || !legs.every(x=>paid.some(y=>x.leg===y.leg &&
        x.amount===y.amount && x.address===y.address))) throw Error('Payout mismatch');
  const settled = new Date(Number(sale.settled)).toISOString();
  return sql`WITH receipt AS (
    INSERT INTO nftree_primary_receipts(nonce,listing,item,digest,event_index,settled_at)
    VALUES (${nonce},${sale.listing},${sale.id},${digest},${index},${settled})
    ON CONFLICT(nonce) DO NOTHING RETURNING *
  ), commission AS (
    INSERT INTO nftree_referral_commissions
      (network,transaction_id,event_index,code,recipient,asset,decimals,amount_atomic,settled_at)
    SELECT 'sui:mainnet',digest,event_index,${record.code},${sale.recipient},'0x2::sui::SUI',
      9,${sale.referral}::numeric,settled_at FROM receipt WHERE ${sale.recipient}::text IS NOT NULL
  ) SELECT digest,event_index FROM receipt`;
}
