import {SuinsClient,SuinsTransaction,ALLOWED_METADATA} from '@mysten/suins';
import {Transaction} from '@mysten/sui/transactions';
import {normalizeName} from '../public/suins-names.js';
export async function buildAvatarTransaction({client,owner,name,avatar,loadCollection,suins=new SuinsClient({client,network:'mainnet'})}){
 name=normalizeName(name);if(!name)throw Error('Enter the SuiNS name you own.');
 if(!/^0x[a-f0-9]{64}$/i.test(avatar))throw Error('Select an NFTree avatar.');
 const record=await suins.getNameRecord(name);
 if(!record?.nftId||Number(record.expirationTimestampMs)<=Date.now())throw Error('This SuiNS name is missing or expired.');
 const {object}=await client.core.getObject({objectId:record.nftId});
 if(object.owner?.AddressOwner?.toLowerCase()!==owner.toLowerCase())throw Error('The connected wallet must directly own this SuiNS name. Names held in kiosks or managed by another wallet cannot be updated here.');
 const collection=await loadCollection(owner);
 if(collection.warnings?.length)throw Error('NFTree ownership could not be fully checked. Refresh and try again.');
 if(!collection.items?.some(item=>item.nftree&&item.id===avatar))throw Error('This NFTree is no longer in your collection. Refresh and choose another.');
 const transaction=new Transaction();transaction.setSender(owner);
 new SuinsTransaction(suins,transaction).setUserData({nft:record.nftId,key:ALLOWED_METADATA.avatar,value:avatar,isSubname:name.split('.').length>2});
 return transaction;
}
