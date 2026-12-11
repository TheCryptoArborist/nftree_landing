import test from 'node:test';
import assert from 'node:assert/strict';
import {kioskListing,galleryItem,NFTREE_TYPE} from '../netlify/functions/grove-core.mjs';
import {suiPrice,marketLabel,compareArt,tradeportLink} from '../public/grove-market.js';
const id='0x'+'a'.repeat(64);
const field=(exclusive,price)=>{const bcs=Buffer.alloc(8);bcs.writeBigUInt64LE(BigInt(price));return {name:{type:'0x2::kiosk::Listing',bcs:Buffer.concat([Buffer.from(id.slice(2),'hex'),Buffer.from([exclusive])])},value:{type:'u64',bcs}};};
test('native kiosk prices retain full u64 precision and restricted listings stay distinct',()=>{
 const listed=kioskListing(field(0,'18446744073709551615'));
 assert.equal(listed.id,id);assert.equal(listed.status,'listed');assert.equal(suiPrice(listed.priceMist),'18446744073.709551615 SUI');
 assert.equal(kioskListing(field(1,'1')).status,'restricted');
 assert.equal(suiPrice('0'),'0 SUI');assert.equal(suiPrice('1'),'0.000000001 SUI');assert.equal(suiPrice('-1'),'');
 const missing=field(0,1);delete missing.value;assert.equal(kioskListing(missing).priceMist,null);
 assert.equal(marketLabel({market:kioskListing(missing)}),'Listed · Price unavailable');
 assert.equal(marketLabel({market:kioskListing(field(1,1))}),'Restricted listing · 0.000000001 SUI');
 assert.equal(kioskListing(field(2,1)),null);
 assert.equal(marketLabel({}),'Listing status unavailable');
});
test('metadata traits are sourced only from exact NFTree fields and links select the artwork',()=>{
 const item=galleryItem({objectId:id,type:NFTREE_TYPE,json:{number:'218',rarity:'Legendary',name:'Tree #218'}});
 assert.deepEqual(item.traits,[{name:'Rarity',value:'Legendary'},{name:'NFT number',value:'218'}]);
 const url=new URL(tradeportLink(item));assert.equal(url.searchParams.get('tokenId'),id);assert.equal(url.searchParams.get('modalSlug'),NFTREE_TYPE);
 assert.equal(tradeportLink({...item,nftree:false}),'');
 assert.deepEqual(galleryItem({objectId:id,type:NFTREE_TYPE,json:{name:'Unknown'}}).traits,[]);
});
test('number, rarity and listing sorting handle unknown data without inventing listings',()=>{
 const a={name:'Tree #2',number:'2',rarity:'Common',market:{status:'wallet'}},b={name:'Tree #10',number:'10',rarity:'Epic',market:{status:'listed'}},c={name:'Tree #3',rarity:'Unknown',market:{status:'unknown'}};
 assert.deepEqual([b,c,a].sort(compareArt('number')),[a,c,b]);
 assert.deepEqual([a,c,b].sort(compareArt('number-desc')),[b,c,a]);
 assert.deepEqual([a,c,b].sort(compareArt('rarity')),[b,a,c]);
 assert.equal([a,c,b].sort(compareArt('listed'))[0],b);
 assert.equal([b,c,a].sort(compareArt('unlisted'))[0],a);
});
