import {admin, inventory} from './model.js?v=6';
import {allocation} from '../allocation.js';

export function walletRows(review,grove,now) {
  const time = Date.parse(grove.fetchedAt);
  if (!Number.isFinite(time) || now-time>180000 || time-now>60000 ||
      grove.owner!==admin || !Array.isArray(grove.warnings) || grove.warnings.length ||
      !Array.isArray(grove.items) || !Array.isArray(review)) throw Error('Incomplete wallet scan');
  const counts = new Map(), byId = new Map();
  for (const item of grove.items) {
    if (byId.has(item.id)) throw Error('Duplicate custody record');
    byId.set(item.id,item);
    if (item.nftree) counts.set(Number(item.number),(counts.get(Number(item.number))||0)+1);
  }
  const history = new Map(review.map(([id,,state])=>[id,state]));
  if (history.size!==review.length) throw Error('Duplicate history');
  // Empty external input is never evidence that an NFT is free for sale.
  return inventory(review,grove,{listings:[]}).map(row=>{
    const item = byId.get(row.id);
    if (row.source==='Kiosk') return {...row,locked:true,reason:'Kiosk custody'};
    if (row.locked) return row;
    if (history.get(row.id)!=='wallet' || item.kiosk!=='' || item.listed!==false ||
        item.market?.status!=='wallet' || item.market.priceMist!==null ||
        !/^\d+$/.test(String(item.number)) || counts.get(Number(item.number))!==1)
      return {...row,locked:true,reason:'Verify direct ownership'};
    return row;
  }).sort((a,b)=>Number(a.locked)-Number(b.locked));
}

export const walletMarks = drafts => Object.keys(drafts).filter(id=>
  drafts[id]?.source==='Wallet' && drafts[id].review===true);

export function walletReport(review,grove,drafts,now) {
  const ids=walletMarks(drafts);
  if (!ids.length || ids.length>3) throw Error('Mark one to three wallet drafts.');
  const latest=new Map(walletRows(review,grove,now).map(x=>[x.id,x]));
  const items=ids.map(id=>{
    const row=latest.get(id), d=drafts[id];
    if (!row || row.locked || row.source!=='Wallet' || d.ask!==null ||
        d.listing || d.kiosk || d.listingObject || d.listedAt)
      throw Error('Recheck wallet custody before reviewing the batch.');
    return {original:id,number:Number(row.number),custody:'Wallet',proposed:d.price,
      withReferral:allocation(d.price,true),direct:allocation(d.price,false),approved:false};
  }).sort((a,b)=>a.number-b.number);
  const sum=read=>String(items.reduce((n,item)=>n+BigInt(read(item)),0n));
  const split=type=>Object.fromEntries(['treasury','donation','referral','project','developer']
    .map(key=>[key,sum(x=>x[type][key])]));
  return {purpose:'Planning only. Unsold history and owner approval outstanding.',
    source:'Wallet',admin,approved:false,unit:'MIST',checkedAt:new Date(now).toISOString(),
    walletScan:grove.fetchedAt,items,totals:{proposed:sum(x=>x.proposed),
      withReferral:split('withReferral'),direct:split('direct')}};
}
