const collection = '0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
export function tradeportLink(item) {
  if (!item.nftree || !/^0x[0-9a-f]{64}$/i.test(item.id)) return '';
  const url = new URL(`https://www.tradeport.xyz/sui/collection/${collection}`);
  url.search = new URLSearchParams({tab:'items',tokenId:item.id,modalSlug:collection,modalChain:'sui'});
  return url.href;
}
export function suiPrice(value) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return '';
  const amount = BigInt(value), fraction = (amount % 1000000000n).toString().padStart(9,'0').replace(/0+$/, '');
  return `${amount / 1000000000n}${fraction ? '.' + fraction : ''} SUI`;
}
export function marketLabel(item) {
  const price = suiPrice(item.market?.priceMist);
  switch(item.market?.status) {
    case 'listed': return `Listed${price ? ' · ' + price : ' · Price unavailable'}`;
    case 'restricted': return `Restricted listing${price ? ' · ' + price : ' · Price unavailable'}`;
    case 'unlisted': return 'No active kiosk listing';
    case 'wallet': return 'Held in wallet';
    default: return 'Listing status unavailable';
  }
}
const rank = item => ({common:0,rare:1,epic:2,legendary:3,mythic:4,'one of one':5})[String(item.rarity).toLowerCase()] ?? -1;
export function compareArt(sort, layout) {
  const name = (a,b) => a.name.localeCompare(b.name, undefined, {numeric:true});
  const number = item => /^\d+$/.test(String(item.number)) ? BigInt(item.number) : BigInt(item.name.match(/#(\d+)/)?.[1] || 0);
  return (a,b) => {
    if (sort === 'number' || sort === 'number-desc') { const x=number(a), y=number(b); return (x<y?-1:x>y?1:0)*(sort==='number-desc'?-1:1)||name(a,b); }
    if (sort === 'rarity' || (sort === 'layout' && layout === 'rarity')) return rank(b)-rank(a)||name(a,b);
    if (sort === 'unlisted') return Number(['wallet','unlisted'].includes(b.market?.status))-Number(['wallet','unlisted'].includes(a.market?.status))||name(a,b);
    if (sort === 'listed') return Number(b.market?.status==='listed')-Number(a.market?.status==='listed')||name(a,b);
    return name(a,b);
  };
}
