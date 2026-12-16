import { allocation } from '../allocation.js';

export const admin = '0x485953e2eadf4aa02af950cf8e914fbd2b67523385e73c36118341459d8d45c4';
const excluded = '0xd004b6085b247f51223ccccfa9a293496f1b0fe86ddfd3258632e7cc4df24ce0';
export const message = (time, nonce) => [
  'NFTree.net • Inventory review', 'https://nftree.net', 'Sui mainnet', admin,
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
  const history = new Map(review.map(([id,number,status])=>[id,{number,status}]));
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
  for (const x of grove.items) {
    if (x.nftree && x.type === '0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT')
      add(x.id,x.number,x.rarity,x.image,x.kiosk?'Kiosk':'Wallet',null,false);
  }
  for (const x of feed.listings) {
    const id = x.nftObjectId.toLowerCase();
    const prior = items.get(id);
    if (x.owner.toLowerCase() !== admin) {
      if (prior) Object.assign(prior,{locked:true,reason:'Conflicting owner'});
      continue;
    }
    add(id,x.nftreeNumber,x.rarity,x.imageUrl,'TradePort',x.priceMist,
      prior && prior.source !== 'Kiosk');
  }
  return [...items.values()].sort((a,b)=>Number(a.number)-Number(b.number));
}
