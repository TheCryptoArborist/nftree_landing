// A separate, read-only view. Never add this record to the order service.
import {preview} from './preview-release.js';
export const market='0x161a421c6a2a1abde5ebde045c9f9c57c7b63dcc715b36e9f7cf311485b6798d';
export const listing='0x8d020acd5a7f5893b39e84622e88df002e0071d3b5ce46578e88512f942014bf';
export const id='0xd9e8d79508193e4a1836171c40ca9a601a15101047fe5b1d041e3ed82d493f3e';
export const moduleName='0x32dbc1d663ebe44154a11109c10a906ffd4c27e07137ff70d515a7280a635db3::dual::';
const nft='0xf6c6d439ea0da2f3e9ba79e4992a7a4c113215fbf54c442ac9020c315f953705::collection::NFT';
export const listingFields=`
  ${preview.fields}
  market:object(address:$market){owner{__typename} asMoveObject{contents{type{repr} json}}}
  listing:object(address:$listing){owner{__typename} previousTransaction{digest} asMoveObject{contents{type{repr} json}}}
`;
const query=`query PausedListing($market:SuiAddress!,$listing:SuiAddress!){
 chainIdentifier checkpoint{timestamp query{${listingFields}}}
}`;

export async function pausedListing(){
  const response=await fetch('https://graphql.mainnet.sui.io/graphql',{
    method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
    signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json'},
    body:JSON.stringify({query,variables:{market,listing}})
  });
  if(!response.ok) throw Error('Listing unavailable');
  return validateListing(await response.json());
}

export function validateListing({data,errors}){
  if(errors || data?.chainIdentifier!=='4btiuiMPvEENsttpZC7CZ53DruC3MAgfznDbASZ7DR6S' ||
     !(Math.abs(Date.now()-Date.parse(data.checkpoint.timestamp))<60000)) throw Error('Stale listing');
  const {market:m,listing:l}=data.checkpoint.query;
  if(preview.packageId){
    const {release,signing}=data.checkpoint.query;
    const value=signing?.dynamicField?.value;
    if(release?.address!==preview.packageId||value?.type?.repr!=='vector<u8>'||value.bcs!==preview.key)
      throw Error('Checkout release changed');
  }
  const state=m?.asMoveObject?.contents, offer=l?.asMoveObject?.contents;
  const sale=offer?.json, item=sale?.item;
  if(m?.owner?.__typename!=='Shared' || l?.owner?.__typename!=='Shared' ||
     state?.type.repr!==moduleName+'Market' || state.json.id!==market ||
     state.json.paused!==true || state.json.consents!==15 || state.json.generation!==preview.generation ||
     l.previousTransaction?.digest!=='3mz53BLNFpjUepWZSwEuxyigEgDAqJqd1XUxSVxav1sA' ||
     offer?.type.repr!==moduleName+'Listing<'+nft+'>' || sale.id!==listing ||
     sale.market!==market || sale.fixed!==false || sale.revision!=='1' || sale.price!=='25000000000' ||
     item?.id!==id || String(item.number)!=='2501' || item.rarity!=='Common') throw Error('Listing changed');
  return {listing,id,number:'2501',price:sale.price,rarity:item.rarity,image:item.image_url,previewOnly:true};
}
