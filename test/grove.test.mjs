import test from 'node:test';
import assert from 'node:assert/strict';
import { galleryItem, kioskId, loadGrove, mediaUrl, NFTREE_TYPE } from '../netlify/functions/grove-core.mjs';
const id = n => `0x${n.toString(16).padStart(64, '0')}`;
const nft = (n, type = NFTREE_TYPE) => ({objectId:id(n),type,json:{name:`Tree #${n}`,rarity:'Rare',image_url:'ipfs://art/image.png'}});
test('gallery uses exact NFTree type and excludes coins and unsafe image protocols', () => {
  assert.equal(galleryItem(nft(1)).nftree,true);
  assert.equal(galleryItem(nft(2,'0x3::collection::NFT')).nftree,false);
  assert.equal(galleryItem(nft(3,'0x2::coin::Coin<0x2::sui::SUI>')),null);
  assert.equal(mediaUrl('javascript:alert(1)'), '');
  assert.equal(mediaUrl('ipfs://ipfs/art/1.png'),'https://ipfs.io/ipfs/art/1.png');
});
test('standard and personal kiosk capabilities yield their controlled kiosk', () => {
  assert.equal(kioskId({type:'0x2::kiosk::KioskOwnerCap',json:{for:id(8)}}),id(8));
  assert.equal(kioskId({type:'0x9::personal_kiosk::PersonalKioskCap',json:{cap:{for:id(9)}}}),id(9));
});
test('paginates wallet and kiosk ownership, deduplicates and labels listings', async () => {
  const calls=[];
  const client={
    async listOwnedObjects({cursor}) { calls.push(cursor); return cursor ? {objects:[nft(1),{type:'0x2::kiosk::KioskOwnerCap',json:{for:id(8)}}],hasNextPage:false} : {objects:[nft(1)],hasNextPage:true,cursor:'next'}; },
    async listDynamicFields({cursor}) { return cursor ? {dynamicFields:[{$kind:'DynamicField',name:{type:'0x2::kiosk::Listing',bcs:Uint8Array.from([...Buffer.from(id(2).slice(2),'hex'),1])}}],hasNextPage:false} : {dynamicFields:[{$kind:'DynamicObject',childId:id(2),name:{type:'item'}}],hasNextPage:true,cursor:'next'}; },
    async getObjects(){return {objects:[nft(2)]};}
  };
  const result=await loadGrove(client,id(7));
  assert.equal(calls.length,2); assert.equal(result.items.length,2);
  assert.equal(result.items[1].listed,true); assert.equal(result.items[1].kiosk,id(8)); assert.deepEqual(result.warnings,[]);
});
test('partial kiosk failures remain visible as warnings, not complete empty galleries', async () => {
  const result=await loadGrove({listOwnedObjects:async()=>({objects:[nft(1),{type:'0x2::kiosk::KioskOwnerCap',json:{for:id(8)}}],hasNextPage:false}),listDynamicFields:async()=>{throw Error('offline')}},id(7));
  assert.equal(result.items.length,1); assert.equal(result.warnings.length,1);
});

test('media fallbacks preserve the original IPFS content and reject script URLs', async () => {
  const {artworkSources}=await import('../public/grove-media.js');
  const path='bafybeia7ouohy5yngo6og7tftun7ukoi6pisywerqaygkvwq6qeeitv4wa';
  assert.deepEqual(artworkSources(`https://ipfs.io/ipfs/${path}`),[`https://ipfs.io/ipfs/${path}`,`https://gateway.pinata.cloud/ipfs/${path}`,`https://dweb.link/ipfs/${path}`]);
  assert.deepEqual(artworkSources('javascript:alert(1)'),[]);
  assert.deepEqual(artworkSources('https://example.com/art.png'),['https://example.com/art.png']);
});

test('kiosk enrichment requests listing values and preserves restricted price data', async()=>{
 const price=Buffer.alloc(8);price.writeBigUInt64LE(25000000000n);
 const result=await loadGrove({
  listOwnedObjects:async()=>({objects:[{type:'0x2::kiosk::KioskOwnerCap',json:{for:id(8)}}],hasNextPage:false}),
  listDynamicFields:async({include})=>{assert.equal(include.value,true);return {hasNextPage:false,dynamicFields:[{$kind:'DynamicObject',childId:id(2),name:{type:'item'}},{$kind:'DynamicField',name:{type:'0x2::kiosk::Listing',bcs:Buffer.concat([Buffer.from(id(2).slice(2),'hex'),Buffer.from([1])])},value:{type:'u64',bcs:price}}]};},
  getObjects:async()=>({objects:[nft(2)]})
 },id(7));
 assert.equal(result.items[0].listed,true);assert.equal(result.items[0].market.status,'restricted');assert.equal(result.items[0].market.priceMist,'25000000000');
});
