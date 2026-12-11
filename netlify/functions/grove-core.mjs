export const NFTREE_TYPE = '0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
const systemType = (type, suffix) => new RegExp(`^0x0*2::${suffix}$`).test(type || '');
export function mediaUrl(value) {
  if (typeof value !== 'string') return '';
  const url = value.startsWith('ipfs://') ? `https://ipfs.io/ipfs/${value.slice(7).replace(/^ipfs\//, '')}` : value;
  try { return ['https:', 'http:'].includes(new URL(url).protocol) ? url : ''; } catch { return ''; }
}
export function kioskId(object) {
  if (systemType(object.type, 'kiosk::KioskOwnerCap')) return object.json?.for;
  if (object.type?.endsWith('::personal_kiosk::PersonalKioskCap')) return object.json?.cap?.for;
  return null;
}
export function kioskListing(field) {
  if (!systemType(field.name?.type, 'kiosk::Listing') || field.name.bcs?.length !== 33) return null;
  const bytes = field.name.bcs;
  if (bytes[32] > 1) return null;
  const price = field.value?.type === 'u64' && field.value.bcs?.length === 8
    ? Buffer.from(field.value.bcs).readBigUInt64LE().toString() : null;
  return { id: `0x${Buffer.from(bytes.slice(0, 32)).toString('hex')}`, status: bytes[32] ? 'restricted' : 'listed', priceMist: price, currency: 'SUI' };
}
export function galleryItem(object, kiosk = '', listed = false) {
  if (!object || object instanceof Error || !object.objectId || !object.type) return null;
  const fields = object.json || {};
  const display = object.display?.output || {};
  const nftree = object.type === NFTREE_TYPE;
  // Coins, capabilities and other ordinary Move objects are not gallery art.
  if (/::coin::Coin<|::.*Cap(?:<|$)/.test(object.type)) return null;
  const image = mediaUrl(display.image_url || fields.image_url || fields.url);
  if (!nftree && !image) return null;
  const text = (value, fallback = '') => typeof value === 'string' ? value.slice(0, 500) : fallback;
  return {
    id: object.objectId, type: object.type, nftree,
    name: text(display.name || fields.name, nftree ? `NFTree #${fields.number ?? '?'}` : 'Untitled NFT'),
    image, rarity: nftree ? text(fields.rarity, 'Unranked') : '',
    collection: nftree ? 'NFTree' : text(display.collection_name, object.type.split('::').slice(-2).join(' · ')),
    description: text(display.description || fields.description), kiosk, listed,
    number: nftree && /^\d+$/.test(String(fields.number)) ? String(fields.number) : null,
    traits: nftree ? [
      ...(typeof fields.rarity === 'string' ? [{name:'Rarity',value:text(fields.rarity)}] : []),
      ...(/^\d+$/.test(String(fields.number)) ? [{name:'NFT number',value:String(fields.number)}] : []),
    ] : [],
    market: {status: kiosk ? 'unknown' : 'wallet', priceMist:null},
  };
}
export async function loadGrove(client, owner, signal) {
  const items = new Map(), kiosks = new Set(), warnings = [];
  const include = { json: true, display: true };
  let ownedComplete = false;
  try {
    let cursor;
    for (let page = 0; page < 60; page++) {
      const result = await client.listOwnedObjects({ owner, limit: 100, cursor, include, signal });
      for (const object of result.objects) {
        const kiosk = kioskId(object);
        if (typeof kiosk === 'string' && /^0x[0-9a-f]{64}$/i.test(kiosk)) kiosks.add(kiosk);
        const item = galleryItem(object);
        if (item) items.set(item.id, item);
      }
      if (!result.hasNextPage) { ownedComplete = true; break; }
      if (!result.cursor || result.cursor === cursor) throw new Error('Invalid owner pagination');
      cursor = result.cursor;
    }
  } catch (error) {
    if (!items.size && !kiosks.size) throw error;
  }
  if (!ownedComplete) warnings.push('Some wallet items could not be loaded. Refresh to try again.');
  for (const kiosk of kiosks) {
    try {
      const children = [], listings = new Map();
      let cursor, complete = false;
      for (let page = 0; page < 60; page++) {
        const result = await client.listDynamicFields({ parentId: kiosk, limit: 100, cursor, include: {value:true}, signal });
        for (const field of result.dynamicFields) {
          if (field.$kind === 'DynamicObject' && field.childId) children.push(field.childId);
          const listing = kioskListing(field);
          if (listing && (!listings.has(listing.id) || listing.status === 'listed')) listings.set(listing.id, listing);
        }
        if (!result.hasNextPage) { complete = true; break; }
        if (!result.cursor || result.cursor === cursor) throw new Error('Invalid kiosk pagination');
        cursor = result.cursor;
      }
      if (!complete) warnings.push('A large kiosk could only be partially loaded.');
      for (let offset = 0; offset < children.length; offset += 50) {
        const result = await client.getObjects({ objectIds: children.slice(offset, offset + 50), include, signal });
        for (const object of result.objects) {
          if (object instanceof Error) { warnings.push('Some kiosk artwork could not be loaded.'); continue; }
          const item = galleryItem(object, kiosk, listings.has(object.objectId));
          if (item) {
            item.market = listings.get(item.id) || {status: complete ? 'unlisted' : 'unknown', priceMist:null};
            item.market.checkedAt = new Date().toISOString();
            items.set(item.id, item);
          }
        }
      }
    } catch { warnings.push('A kiosk could not be fully loaded. Refresh to try again.'); }
  }
  return { owner, items: [...items.values()], warnings: [...new Set(warnings)], fetchedAt: new Date().toISOString() };
}
