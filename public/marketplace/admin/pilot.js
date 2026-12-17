import { admin, checkSnapshot, inventory } from './model.js?v=5';
import { allocation } from '../allocation.js';

export function markedIds(drafts) {
  return Object.keys(drafts).filter(id=>drafts[id]?.review === true && drafts[id].source === 'TradePort');
}

export function clearMarks(drafts) {
  const next = {...drafts};
  for (const id of markedIds(drafts)) next[id] = {...next[id],review:false};
  return next;
}

// Resolve every marked original again. Never infer approval from a browser draft.
export function pilotReport(review,grove,feed,drafts,now) {
  checkSnapshot(grove,feed,now);
  const ids = markedIds(drafts);
  if (!ids.length) throw Error('No TradePort drafts marked for review.');
  const latest = new Map(inventory(review,grove,feed).map(row=>[row.id,row]));
  const serials = new Set(), listings = new Set();
  const items = ids.map(id=>{
    const row = latest.get(id), d = drafts[id];
    if (!row || row.locked || row.source !== 'TradePort' || !row.listing ||
        !(row.kiosk || row.listingObject) || row.listing !== d.listing || row.ask !== d.ask ||
        row.kiosk !== d.kiosk || row.listingObject !== d.listingObject || row.listedAt !== d.listedAt ||
        serials.has(Number(row.number)) || listings.has(row.listing)) {
      throw Error('Recheck '+(row?'#'+row.number:id.slice(0,10)+'…')+' before reviewing the batch.');
    }
    serials.add(Number(row.number));
    listings.add(row.listing);
    return {
      original:id,number:Number(row.number),listing:row.listing,listedAt:row.listedAt,
      custody:row.kiosk?'Kiosk':'Listing object',container:row.kiosk || row.listingObject,
      tradePort:row.ask,proposed:d.price,withReferral:allocation(d.price,true),
      direct:allocation(d.price,false),approved:false
    };
  }).sort((a,b)=>a.number-b.number);
  const sum = read=>String(items.reduce((n,item)=>n+BigInt(read(item)),0n));
  const split = type=>Object.fromEntries(['treasury','donation','referral','project','developer']
    .map(key=>[key,sum(item=>item[type][key])]));
  return {
    purpose:'Planning only. Independent provenance review and owner approval outstanding.',
    admin,approved:false,unit:'MIST',checkedAt:new Date(now).toISOString(),
    walletScan:grove.fetchedAt,tradePortScan:feed.fetchedAt,
    totals:{tradePort:sum(x=>x.tradePort),proposed:sum(x=>x.proposed),
      withReferral:split('withReferral'),direct:split('direct')},items
  };
}
