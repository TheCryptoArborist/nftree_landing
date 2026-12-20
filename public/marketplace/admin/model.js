import { allocation } from '../allocation.js';

export const admin = '0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4';
const excluded = '0xd004b6085b247f51223ccccfa9a293496f1b0fe86ddfd3258632e7cc4df24ce0';
export const message = (time, nonce, origin = 'https://nftree.net') => [
  'NFTree.net • Inventory review', origin, 'Sui mainnet', admin,
  'Read the project review list only. No listing, transfer or payment.',
  new Date(time).toISOString(), nonce,
].join('\n');

export function priceMist(input) {
  const match = /^(0|[1-9]\d{0,10})(?:\.(\d{1,9}))?$/.exec(input.trim());
  if (!match) throw Error('Enter a SUI amount with up to nine decimal places.');
  const price = String(BigInt(match[1] + (match[2] || '').padEnd(9,'0')));
  try { allocation(price,true); }
  catch { throw Error('Use a positive amount in steps of 0.0000002 SUI, within the Sui limit.'); }
  return price;
}

export function sui(mist) {
  const n = BigInt(mist);
  return String(n / 1000000000n) + ('.'+String(n % 1000000000n).padStart(9,'0')).replace(/0+$/,'').replace(/\.$/,'');
}

export function inventory(review, grove, feed) {
  if (grove.owner !== admin || grove.warnings.length) throw Error('Wallet scan incomplete. Refresh to retry.');
  const history = new Map(review.map(([id,number,status,pin])=>[id,{number,status,pin}]));
  const items = new Map();
  function add(id, number, rarity, image, source, ask, conflict) {
    if (!/^0x[a-f0-9]{64}$/.test(id)) return;
    const old = history.get(id);
    const prior = items.get(id);
    const sold = id === excluded || Number(number) === 221 || old?.status === 'sold';
    const locked = sold || conflict || prior?.locked || old?.number !== Number(number)
      || !['external','wallet'].includes(old?.status);
    items.set(id,{id,number,rarity,image,source,ask,locked,
      reason:sold?'Prior sale':locked?'History or custody unresolved':'Pending independent review'});
  }
  const custody = new Map();
  for (const x of grove.items) {
    if (x.nftree && x.type === '0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT')
    {
      add(x.id,x.number,x.rarity,x.image,x.kiosk?'Kiosk':'Wallet',null,custody.has(x.id));
      custody.set(x.id,x);
    }
  }
  const seen = new Set();
  for (const x of feed.listings) {
    if (!x.listingId || seen.has(x.listingId)) throw Error('Ambiguous listing identity');
    seen.add(x.listingId);
    const id = x.nftObjectId.toLowerCase();
    const prior = items.get(id);
    if (x.owner.toLowerCase() !== admin) {
      if (prior) Object.assign(prior,{locked:true,reason:'Conflicting owner'});
      continue;
    }
    add(id,x.nftreeNumber,x.rarity,x.imageUrl,'TradePort',x.priceMist,
      prior && prior.source !== 'Kiosk');
    const row = items.get(id);
    if (!row || row.locked) continue;
    const old = history.get(id), pin = old.pin, held = custody.get(id);
    let reason = '';
    if (Number(row.number) === 1002) reason = 'Replacement listing';
    else if (old.status !== 'external' || !pin || pin.listing !== x.listingId
      || !pin.listedAt || pin.listedAt !== x.listedAt || pin.ask !== x.priceMist)
      reason = 'Listing changed';
    else if (!pin.kiosk) {
      if (held || !pin.object || !grove.verifiedListings?.some(v=>v.id===id && v.object===pin.object))
        reason = 'Listing custody unverified';
    }
    else if (held?.kiosk !== pin.kiosk || !held.listed || held.market?.status !== 'restricted'
      || held.market.id !== id || held.market.currency !== 'SUI' || held.market.priceMist !== x.priceMist)
      reason = 'Check kiosk custody';
    if (!reason) {
      try { allocation(x.priceMist,true); } catch { reason = 'Check price'; }
    }
    if (reason) Object.assign(row,{locked:true,reason});
    else Object.assign(row,{listing:x.listingId,kiosk:pin.kiosk,listingObject:pin.object,listedAt:x.listedAt});
  }
  for (const row of items.values()) {
    if (row.source !== 'TradePort' && history.get(row.id)?.status === 'external')
      Object.assign(row,{locked:true,reason:'TradePort listing missing'});
  }
  return [...items.values()].sort((a,b)=>Number(a.number)-Number(b.number));
}


// Prepare browser drafts only. Keep existing custom prices and review flags intact.
export function tradePortPlan(rows, drafts) {
  const additions = [];
  let total = 0n, held = 0, existing = 0;
  for (const x of rows) {
    if (x.source !== 'TradePort') continue;
    if (x.locked || !x.listing || (!x.kiosk && !x.listingObject) || !x.listedAt) { held++; continue; }
    if (drafts[x.id]) { existing++; continue; }
    allocation(x.ask,true);
    additions.push(x);
    total += BigInt(x.ask);
  }
  return {additions,total:String(total),held,existing};
}

export function checkSnapshot(grove,feed,now) {
  if (feed.collectionId !== 'c9e46101-b0d0-4251-8731-212792288300'
    || feed.source !== 'tradeport-graphql' || feed.count !== feed.listings.length
    || feed.complete !== true || feed.ambiguous !== false ||
    [grove.fetchedAt,feed.fetchedAt].some(t=>!Number.isFinite(Date.parse(t))
      || now-Date.parse(t)>180000 || Date.parse(t)-now>60000))
    throw Error('Refresh the inventory before copying prices.');
}

export function draft(x, price) {
  return {price,source:x.source,ask:x.ask,review:false,listing:x.listing,kiosk:x.kiosk,listingObject:x.listingObject,listedAt:x.listedAt};
}

export function copyBatch(plan,fresh,drafts) {
  const matches = new Map(tradePortPlan(fresh,drafts).additions.map(x=>[x.id,x]));
  const next = {...drafts};
  for (const x of plan.additions) {
    const y = matches.get(x.id);
    if (!y || y.listing !== x.listing || y.kiosk !== x.kiosk || y.listingObject !== x.listingObject ||
        y.listedAt !== x.listedAt || y.ask !== x.ask) throw Error();
    next[y.id] = draft(y,y.ask);
  }
  return next;
}
