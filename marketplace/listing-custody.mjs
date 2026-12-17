import { NFTREE_TYPE } from '../netlify/functions/grove-core.mjs';
import { admin } from '../public/marketplace/admin/model.js';
import review from './admin-review.mjs';

const listingType = '0xff2251ea99230ed1cbe3a347a209352711c6723fcdcd9286e16636e65bb55cab::tradeport_listings::SimpleListing<'+NFTREE_TYPE+'>';
const fieldType = '0x2::dynamic_field::Field<0x2::dynamic_object_field::Wrapper<0x2::object::ID>,0x2::object::ID>';
const idOf = value => value?.id ?? value;
const matches = (obj,id,parent) => obj?.objectId === id && obj.owner?.ObjectOwner === parent
  && idOf(obj.json?.id) === id;

export function linkedListing([id,number,status,pin],objects) {
  if (status !== 'external' || !pin?.object || !pin.parent || !pin.wrapper || pin.kiosk) return false;
  const nft = objects.get(id), field = objects.get(pin.wrapper), sale = objects.get(pin.object);
  return matches(nft,id,pin.wrapper) && nft.type === NFTREE_TYPE && String(nft.json.number) === String(number)
    && matches(field,pin.wrapper,pin.object)
    && field.type?.replace(/0x0+2::/g,'0x2::').replaceAll(' ','') === fieldType
    && idOf(field.json.name?.name) === id && idOf(field.json.value) === id
    && matches(sale,pin.object,pin.parent) && sale.type === listingType
    && idOf(sale.json.nft_id) === id && sale.json.seller === admin
    && sale.json.price === pin.ask && sale.json.maybe_seller_kiosk_id === null;
}

// Only reviewed IDs. A missing object or failed read never unlocks another record.
export async function listingCustody(client,signal) {
  const targets = review.filter(row=>row[3]?.object);
  const ids = targets.flatMap(([id,,,pin])=>[id,pin.wrapper,pin.object]);
  const byId = new Map();
  for (let i=0;i<ids.length;i+=48) {
    const objectIds = ids.slice(i,i+48);
    const {objects} = await client.getObjects({objectIds,include:{json:true},signal});
    for (const obj of objects) {
      if (obj && !(obj instanceof Error) && objectIds.includes(obj.objectId)) byId.set(obj.objectId,obj);
    }
  }
  return targets.filter(row=>linkedListing(row,byId)).map(([id,,,pin])=>({id,object:pin.object}));
}
