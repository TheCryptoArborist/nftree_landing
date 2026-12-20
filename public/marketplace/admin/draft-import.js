import {admin, draft, priceMist, sui} from './model.js?v=6';

export function mergeDrafts(file, rows, existing) {
  if (file?.purpose !== 'Planning only' || file.admin !== admin ||
      !Array.isArray(file.items) || file.items.length > 10000) throw Error('Invalid draft export');
  const available = new Map(rows.map(x => [x.id,x]));
  const seen = new Set();
  const next = {...existing};
  let added = 0;
  for (const item of file.items) {
    const id = item?.original;
    if (typeof id !== 'string' || !/^0x[a-f0-9]{64}$/.test(id) || seen.has(id))
      throw Error('Invalid or duplicate NFTree');
    seen.add(id);
    const x = available.get(id);
    if (!x || x.locked || Object.hasOwn(existing,id) || item.approved !== false ||
        !['Draft','For review'].includes(item.status) || item.number !== x.number ||
        item.source !== x.source || item.externalPriceMist !== x.ask ||
        item.tradePortListing !== x.listing || item.kiosk !== x.kiosk ||
        item.listingObject !== x.listingObject || item.listedAt !== x.listedAt) continue;
    const price = item.proposedMist;
    if (typeof price !== 'string' || !/^[1-9][0-9]{0,19}$/.test(price) ||
        item.proposedSui !== sui(price) || priceMist(item.proposedSui) !== price)
      throw Error('Invalid draft price');
    next[id] = draft(x,price);
    added++;
  }
  return {next,added,skipped:file.items.length-added};
}
